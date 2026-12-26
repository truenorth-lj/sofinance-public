import "server-only";

import { PublicKey, type Connection, type ParsedTransactionWithMeta } from "@solana/web3.js";
import { computePositionPerformance, computeTokenNativeMetrics } from "@sofinance/engine/position-performance-math";
import type { PairMintHints } from "@sofinance/engine/protocols/types";
import { rpcProvider, type RpcProvider } from "@sofinance/engine/rpc";
import { capitalTimelineFromHistory } from "./position-capital-flows";
import { aggregateCashflowsForPosition, type PositionCashflowEvent, type PositionEventContext } from "./position-performance-events";
import {
  fetchPositionHistoryTransactions, skippedPositionHistory, toChronological, type HistoryConnection,
} from "./position-performance-history";
import { loadPerformanceHistory } from "./position-performance-history-load";
import type { PositionHistoryEvent, PositionPerformanceResult } from "./position-performance";
import {
  assemblePerformanceResult, capMaxSignatures, priceAndLabel, resolveSymbols,
} from "./position-performance-assemble";
import { getRwaConfig } from "./config/rwa-env";
import { getPositionHistoryStore } from "./position-history-store";
import type { PositionHistoryProgramId, PositionHistoryStore } from "./position-history-store-types";
import type { ParsePositionHistoryReceipt } from "./position-history-sync";
import { matchWrapPairShape } from "./rwa-pairing";

export type SolanaPerformanceHistoryItem = {
  signature: string;
  slot: number;
  blockTime: number | null;
  err: unknown;
  logMessages: string[] | null;
  parsedTransaction?: ParsedTransactionWithMeta;
};

export type SolanaPositionPerformanceSnapshot = {
  positionMint: string;
  positionAccount: string;
  poolId: string;
  mintA: string;
  mintB: string;
  decimalsA: number;
  decimalsB: number;
  tickLower: number;
  tickUpper: number;
  tickCurrent: number;
  rangeSide: PositionPerformanceResult["rangeSide"];
  liquidity: string;
  amounts: { a: bigint; b: bigint };
  uncollected: { a: bigint; b: bigint };
  mintHints: PairMintHints;
  vaultA: string;
  vaultB: string;
  poolPriceBPerA: number | null;
};

export type SolanaPositionPerformanceOptions = {
  wallet?: string;
  maxSignatures?: number;
  skipPricing?: boolean;
  skipHistory?: boolean;
  fetcher?: typeof fetch;
  jupiterApiKey?: string;
  nowSeconds?: number;
  provider?: RpcProvider;
  fallbackConnection?: HistoryConnection;
  signal?: AbortSignal;
  connection?: HistoryConnection & Partial<Pick<Connection, "getAccountInfo">>;
  historyStore?: PositionHistoryStore | null;
};

export type SolanaPositionPerformanceInput = {
  started: number;
  accountsMs: number;
  snapshot: SolanaPositionPerformanceSnapshot;
  context: PositionEventContext;
  programId: PositionHistoryProgramId;
  parseReceipt: ParsePositionHistoryReceipt;
  options: SolanaPositionPerformanceOptions;
  connection: HistoryConnection;
  ownsNft: boolean | null;
  extraAssumptions: readonly string[];
  incompleteMessage: string;
  protocol: string;
  logContext?: Record<string, string>;
  symbols: {
    initialA?: string | null;
    initialB?: string | null;
  };
  tokenNative?: {
    tickCurrent?: number;
    sameAssetWrap?: boolean;
    wrapMatched?: boolean;
    /** Meteora keeps wrap metadata when the pair matches, but token-native wrap also requires binStep 1. */
    sameAssetWrapWhen?: (matched: boolean) => boolean;
  };
};

const INCOMPLETE_MESSAGE = "Position history is incomplete; return percentages are unavailable until the full history is available.";

function resolveHistoryStore(options: SolanaPositionPerformanceOptions): PositionHistoryStore | null {
  // Skip the durable store only when the caller passes historyStore: null.
  // Production adapters always pass a connection (Meteora always; Orca/Byreal
  // whenever Portfolio shares an accountReads batch), so connection must not
  // decide whether Postgres is used.
  if (options.historyStore !== undefined) return options.historyStore;
  try {
    return getRwaConfig().positionHistoryEnabled ? getPositionHistoryStore() : null;
  } catch {
    return null;
  }
}

async function loadHistory(input: {
  snapshot: SolanaPositionPerformanceSnapshot;
  context: PositionEventContext;
  programId: PositionHistoryProgramId;
  parseReceipt: ParsePositionHistoryReceipt;
  options: SolanaPositionPerformanceOptions;
  connection: HistoryConnection;
  maxSignatures: number;
  signal?: AbortSignal;
}): Promise<{ history: PositionHistoryEvent[]; signatureCount: number; truncated: boolean; metric: PositionPerformanceResult["historyFetch"] }> {
  if (input.options.skipHistory) {
    const skipped = skippedPositionHistory();
    return { history: [], signatureCount: skipped.signatureCount, truncated: skipped.truncated, metric: skipped.metric };
  }
  const store = resolveHistoryStore(input.options);
  const provider = input.options.provider ?? rpcProvider();
  if (store) {
    const fetched = await loadPerformanceHistory({
      address: new PublicKey(input.snapshot.positionAccount),
      maxSignatures: input.maxSignatures,
      connection: input.connection,
      provider,
      fallbackConnection: input.options.fallbackConnection,
      context: input.context,
      store,
      signal: input.signal,
      programId: input.programId,
      parseReceipt: input.parseReceipt,
      parseFailure: "throw",
      fallbackOnStoreError: true,
    });
    return fetched;
  }
  const fetched = await fetchPositionHistoryTransactions({
    address: new PublicKey(input.snapshot.positionAccount),
    maxSignatures: input.maxSignatures,
    connection: input.connection,
    provider,
    fallbackConnection: input.options.fallbackConnection,
  });
  const history: PositionHistoryEvent[] = toChronological(fetched.items).flatMap((item) => {
    if (item.err) return [];
    const events = item.parsedTransaction ? input.parseReceipt(item.parsedTransaction, input.context) : [];
    return events.length ? [{ signature: item.signature, blockTime: item.blockTime, slot: item.slot, events }] : [];
  });
  return { history, signatureCount: fetched.signatureCount, truncated: fetched.truncated, metric: fetched.metric };
}

/**
 * Shared holding-period / realized-fee orchestration for Meteora, Orca and Byreal.
 * Venue modules load the position, inject the receipt parser, and keep their own
 * symbol and assumption hooks. Durable Postgres history is used when enabled;
 * a store outage or unmigrated program_id falls back to the RPC reader.
 */
export async function runSolanaPositionPerformance(input: SolanaPositionPerformanceInput): Promise<PositionPerformanceResult> {
  const { snapshot, options } = input;
  const maxSignatures = capMaxSignatures(options.maxSignatures);
  const nowSeconds = options.nowSeconds ?? Math.floor(Date.now() / 1000);
  const fetcher = options.fetcher ?? fetch;
  const fetched = await loadHistory({
    snapshot, context: input.context, programId: input.programId, parseReceipt: input.parseReceipt,
    options, connection: input.connection, maxSignatures, signal: options.signal,
  });
  const history = fetched.history;
  const cashflows = aggregateCashflowsForPosition(history.flatMap((item) => item.events), snapshot.positionMint, snapshot.poolId);
  const opened = history.find((item) => item.events.some((event) => event.kind === "open"));
  const openedAt = opened?.blockTime ?? null;
  const holdingSeconds = openedAt !== null && openedAt > 0 ? Math.max(0, nowSeconds - openedAt) : 0;

  const priced = await priceAndLabel({
    a: { mint: snapshot.mintA, decimals: snapshot.decimalsA, hint: snapshot.mintHints.a },
    b: { mint: snapshot.mintB, decimals: snapshot.decimalsB, hint: snapshot.mintHints.b },
    poolPriceBPerA: snapshot.poolPriceBPerA,
    nowMs: nowSeconds * 1000, skipPricing: options.skipPricing, fetcher, jupiterApiKey: options.jupiterApiKey,
    logContext: input.logContext ?? { protocol: input.protocol, poolId: snapshot.poolId, positionMint: snapshot.positionMint },
  });
  const { pricing, quotes, pricingMs } = priced;
  const sides = {
    deposited: { a: cashflows.depositedA, b: cashflows.depositedB },
    withdrawnPrincipal: { a: cashflows.withdrawnPrincipalA, b: cashflows.withdrawnPrincipalB },
    feesCollected: { a: cashflows.feesCollectedA, b: cashflows.feesCollectedB },
    liquidityAmounts: snapshot.amounts,
    uncollectedFees: snapshot.uncollected,
  };
  const capitalTimeline = capitalTimelineFromHistory({ history, positionMint: snapshot.positionMint, poolId: snapshot.poolId,
    openedAt, evaluatedAt: nowSeconds, liquidityEmpty: snapshot.amounts.a === 0n && snapshot.amounts.b === 0n });
  const metrics = computePositionPerformance({ ...sides, holdingSeconds, capitalTimeline,
    usdPerRawUnitA: pricing.usdPerRawUnitA, usdPerRawUnitB: pricing.usdPerRawUnitB,
    decimalsA: snapshot.decimalsA, decimalsB: snapshot.decimalsB });

  const metadataStarted = Date.now();
  const { symbolA, symbolB } = await resolveSymbols({
    mintA: snapshot.mintA, mintB: snapshot.mintB, fetcher, jupiterApiKey: options.jupiterApiKey,
    initialA: input.symbols.initialA, initialB: input.symbols.initialB, metadata: "prefer",
  });
  const wrap = matchWrapPairShape(symbolA ?? "", symbolB ?? "");
  const wrapMatched = input.tokenNative?.wrapMatched ?? wrap.matched === true;
  const sameAssetWrap = input.tokenNative?.sameAssetWrap
    ?? input.tokenNative?.sameAssetWrapWhen?.(wrapMatched)
    ?? wrapMatched;
  const tokenNative = computeTokenNativeMetrics({
    ...sides, holdingDays: metrics.holdingDays, capitalTimeline, decimalsA: snapshot.decimalsA, decimalsB: snapshot.decimalsB,
    tickCurrent: input.tokenNative?.tickCurrent ?? snapshot.tickCurrent, symbolA, symbolB, sameAssetWrap,
    wrapKind: wrap.matched ? wrap.wrapKind : null, wrappedSide: wrap.matched ? wrap.wrappedSide : null,
    plainSymbol: wrap.matched ? wrap.plainSymbol : null, wrappedSymbol: wrap.matched ? wrap.wrappedSymbol : null,
  });

  const incomplete = fetched.truncated || !opened;
  return assemblePerformanceResult({
    identity: {
      wallet: options.wallet ?? null,
      ownsNft: input.ownsNft,
      positionMint: snapshot.positionMint,
      positionAccount: snapshot.positionAccount,
      poolId: snapshot.poolId,
      mintA: snapshot.mintA,
      mintB: snapshot.mintB,
      decimalsA: snapshot.decimalsA,
      decimalsB: snapshot.decimalsB,
      tickLower: snapshot.tickLower,
      tickUpper: snapshot.tickUpper,
      tickCurrent: snapshot.tickCurrent,
      rangeSide: snapshot.rangeSide,
      liquidity: snapshot.liquidity,
      openedAt,
      evaluatedAt: nowSeconds,
      signatureCount: fetched.signatureCount,
      truncated: fetched.truncated,
      maxSignatures,
      history,
      cashflows: {
        depositedA: cashflows.depositedA.toString(), depositedB: cashflows.depositedB.toString(),
        withdrawnPrincipalA: cashflows.withdrawnPrincipalA.toString(), withdrawnPrincipalB: cashflows.withdrawnPrincipalB.toString(),
        feesCollectedA: cashflows.feesCollectedA.toString(), feesCollectedB: cashflows.feesCollectedB.toString(),
        openCount: cashflows.openCount, increaseCount: cashflows.increaseCount, decreaseCount: cashflows.decreaseCount,
      },
    },
    metrics,
    tokenNative,
    quotes,
    pricing,
    incomplete,
    incompleteMessage: input.incompleteMessage || INCOMPLETE_MESSAGE,
    extraAssumptions: input.extraAssumptions,
    stockIncomplete: incomplete,
    skipPricing: options.skipPricing,
    fetcher,
    signal: options.signal,
    uncollectedFees: snapshot.uncollected,
    historyFetch: fetched.metric,
    started: input.started,
    accountsMs: input.accountsMs,
    pricingMs,
    metadataStarted,
  });
}

export type { PositionCashflowEvent };
