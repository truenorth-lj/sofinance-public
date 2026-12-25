import "@/lib/engine-host";
import "server-only";

import { getAssociatedTokenAddressSync, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { PublicKey, type Connection } from "@solana/web3.js";
import { computePositionPerformance, computeTokenNativeMetrics } from "@sofinance/engine/position-performance-math";
import type { PairMintHints } from "@sofinance/engine/protocols/types";
import { BYREAL_ALLOWLISTED_POOLS, BYREAL_CLMM_PROGRAM_ID } from "@sofinance/engine/protocols/byreal/constants";
import { decodeByrealPersonalPosition, decodeByrealPool, isByrealPersonalPosition, type ByrealPersonalPosition, type ByrealPoolState } from "@sofinance/engine/protocols/byreal/layout";
import { byrealPersonalPositionPda } from "@sofinance/engine/protocols/byreal/pda";
import { rpcConnection, rpcProvider, type RpcProvider } from "@sofinance/engine/rpc";
import { mintAccountHint } from "@sofinance/engine/valuation/multiplier-sources/token2022-scaled-ui";
import { capitalTimelineFromHistory } from "@/lib/position-capital-flows";
import { aggregateCashflowsForPosition, type PositionEventContext } from "@/lib/position-performance-events";
import { fetchPositionHistoryTransactions, skippedPositionHistory, toChronological, type HistoryConnection } from "@/lib/position-performance-history";
import type { PositionHistoryEvent, PositionPerformanceResult } from "@/lib/position-performance";
import { assemblePerformanceResult, capMaxSignatures, PERFORMANCE_READ_TIMEOUT_MS, priceAndLabel, resolveSymbols } from "@/lib/position-performance-assemble";
import type { PositionRangeFacts } from "@/lib/position-range-onchain";
import { matchWrapPairShape } from "@/lib/rwa-pairing";
import { byrealPositionAmounts, byrealPositionSide, listByrealPositions, readByrealUncollectedFees } from "./positions.server";
import { parseByrealPositionCashflowEvents } from "./position-events";

/**
 * Read-only Byreal positions for the MCP read tools and the generic position reader (list, range status, performance), the same
 * three reads Orca and Meteora have. Positions come from the wallet's position NFTs on chain, wherever they were opened; only
 * the allowlisted pool is shown. Nothing here builds or signs a transaction.
 */

export const BYREAL_PROTOCOL = "byreal-clmm" as const;
const BYREAL_POOL_NOT_SUPPORTED = "This Byreal position is in a pool SoFinance does not support yet.";
const allowlisted = (poolId: string) => BYREAL_ALLOWLISTED_POOLS.find((pool) => pool.poolAddress === poolId);

type ByrealConnection = Pick<Connection, "getAccountInfo" | "getMultipleAccountsInfo" | "getTokenAccountsByOwner">;
type ByrealReadOptions = { connection?: ByrealConnection };

export type ByrealListedPosition = {
  protocol: typeof BYREAL_PROTOCOL;
  positionMint: string;
  positionAccount: string;
  poolId: string;
  mintA: string;
  mintB: string;
  tickLower: number;
  tickUpper: number;
  tickCurrent: number;
  rangeSide: "below" | "inside" | "above";
  liquidity: string;
};

type Snapshot = {
  positionMint: string; positionAccount: string; poolId: string; position: ByrealPersonalPosition; pool: ByrealPoolState;
  decimalsA: number; decimalsB: number; rangeSide: "below" | "inside" | "above";
  amounts: { a: bigint; b: bigint }; uncollected: { a: bigint; b: bigint }; mintHints: PairMintHints;
};

async function loadPositionAccount(positionMint: string, connection: ByrealConnection) {
  const positionAccount = byrealPersonalPositionPda(new PublicKey(positionMint)).toBase58();
  const info = await connection.getAccountInfo(new PublicKey(positionAccount), "confirmed");
  if (!info || info.owner.toBase58() !== BYREAL_CLMM_PROGRAM_ID || !isByrealPersonalPosition(info.data)) return null;
  return { positionAccount, position: decodeByrealPersonalPosition(info.data) };
}

/** True when the mint has a Byreal personal-position account. Does not check the allowlist (an unsupported pool still looks like Byreal and later reads throw). */
export async function positionMintLooksLikeByreal(positionMint: string, options: ByrealReadOptions = {}): Promise<boolean> {
  return (await loadPositionAccount(positionMint, options.connection ?? rpcConnection())) !== null;
}

async function readSnapshot(positionMint: string, connection: ByrealConnection): Promise<Snapshot | null> {
  const loaded = await loadPositionAccount(positionMint, connection);
  if (!loaded) return null;
  const { positionAccount, position } = loaded;
  if (position.nftMint !== positionMint) throw new Error("Byreal position NFT mint mismatch");
  if (!allowlisted(position.poolId)) throw new Error(BYREAL_POOL_NOT_SUPPORTED);
  const [poolInfo] = await connection.getMultipleAccountsInfo([new PublicKey(position.poolId)], "confirmed");
  if (!poolInfo || poolInfo.owner.toBase58() !== BYREAL_CLMM_PROGRAM_ID) throw new Error("Byreal pool account missing");
  const pool = decodeByrealPool(poolInfo.data);
  const spec = allowlisted(position.poolId)!;
  if (pool.mint0 !== spec.mintA || pool.mint1 !== spec.mintB) throw new Error("Byreal pool mints do not match the allowlist");
  const [mint0Info, mint1Info] = await connection.getMultipleAccountsInfo([new PublicKey(pool.mint0), new PublicKey(pool.mint1)], "confirmed");
  if (!mint0Info || !mint1Info) throw new Error("Byreal pool mint account missing");
  const amounts = byrealPositionAmounts(position, pool.sqrtPriceX64);
  const uncollected = await readByrealUncollectedFees(connection, { poolId: position.poolId, state: pool }, position);
  return {
    positionMint, positionAccount, poolId: position.poolId, position, pool, decimalsA: pool.decimals0, decimalsB: pool.decimals1,
    rangeSide: byrealPositionSide(position, pool.sqrtPriceX64), amounts: { a: amounts.amount0, b: amounts.amount1 }, uncollected,
    mintHints: { a: mintAccountHint(pool.mint0, mint0Info), b: mintAccountHint(pool.mint1, mint1Info) },
  };
}

/** The wallet's Byreal positions in the allowlisted pool. */
export async function listByrealWalletPositions(wallet: string, options: ByrealReadOptions = {}): Promise<ByrealListedPosition[]> {
  const connection = (options.connection ?? rpcConnection()) as Connection;
  const rows = (await listByrealPositions(wallet, connection)).filter((row) => allowlisted(row.position.poolId));
  if (!rows.length) return [];
  const poolIds = [...new Set(rows.map((row) => row.position.poolId))];
  const infos = await connection.getMultipleAccountsInfo(poolIds.map((id) => new PublicKey(id)), "confirmed");
  const pools = new Map<string, ByrealPoolState>();
  poolIds.forEach((id, index) => {
    const info = infos[index];
    if (!info || info.owner.toBase58() !== BYREAL_CLMM_PROGRAM_ID) throw new Error("Byreal pool account missing");
    pools.set(id, decodeByrealPool(info.data));
  });
  return rows.map(({ positionMint, positionAccount, position }) => {
    const pool = pools.get(position.poolId)!;
    return {
      protocol: BYREAL_PROTOCOL, positionMint, positionAccount, poolId: position.poolId, mintA: pool.mint0, mintB: pool.mint1,
      tickLower: position.tickLower, tickUpper: position.tickUpper, tickCurrent: pool.tickCurrent,
      rangeSide: byrealPositionSide(position, pool.sqrtPriceX64), liquidity: position.liquidity.toString(),
    };
  });
}

function onChainPriceBPerA(sqrtPriceX64: bigint, decimalsA: number, decimalsB: number) {
  const ratio = Number(sqrtPriceX64) / 2 ** 64;
  return ratio * ratio * 10 ** (decimalsA - decimalsB);
}

/** Range facts for `position_get_range_status`, or null when the mint is not a Byreal position. */
export async function readByrealRangeFacts(positionMint: string, options: ByrealReadOptions = {}): Promise<PositionRangeFacts | null> {
  const snapshot = await readSnapshot(positionMint, options.connection ?? rpcConnection());
  if (!snapshot) return null;
  const price = onChainPriceBPerA(snapshot.pool.sqrtPriceX64, snapshot.decimalsA, snapshot.decimalsB);
  if (!Number.isFinite(price) || price <= 0) throw new Error("On-chain pool mid price is not a positive B-per-A value");
  return {
    positionMint, poolId: snapshot.poolId, mintA: snapshot.pool.mint0, mintB: snapshot.pool.mint1,
    decimalsA: snapshot.decimalsA, decimalsB: snapshot.decimalsB, tickLower: snapshot.position.tickLower, tickUpper: snapshot.position.tickUpper,
    tickCurrent: snapshot.pool.tickCurrent, onChainPriceBPerA: price,
  };
}

async function walletHoldsNft(connection: ByrealConnection, wallet: string, mint: string): Promise<boolean> {
  const owner = new PublicKey(wallet);
  const atas = [TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID].map((program) => getAssociatedTokenAddressSync(new PublicKey(mint), owner, true, program));
  const infos = await connection.getMultipleAccountsInfo(atas, "confirmed");
  return infos.some((info) => Boolean(info && info.data.length >= 72 && new PublicKey(info.data.subarray(32, 64)).equals(owner) && info.data.readBigUInt64LE(64) === 1n));
}

export type ByrealPerformanceOptions = {
  connection?: ByrealConnection & Pick<Connection, "getSignaturesForAddress" | "getParsedTransaction">;
  wallet?: string; maxSignatures?: number; skipPricing?: boolean; fetcher?: typeof fetch; jupiterApiKey?: string;
  nowSeconds?: number; provider?: RpcProvider; fallbackConnection?: HistoryConnection;
  signal?: AbortSignal;
  /** Live holdings and prices only; skip the signature-history rebuild. Portfolio uses this before the full read. */
  skipHistory?: boolean;
};

/**
 * Holding-period / realized fee metrics for a Byreal position in the allowlisted pool, from its landed receipts and live on-chain
 * state. Returns null when the mint is not a Byreal position. Fees are collected by decrease instructions (a claim is a decrease
 * of 0 liquidity), so withdrawals and claims land as `decrease` events with their fee amounts. Rewards are not included.
 */
export async function getByrealPositionPerformance(positionMint: string, options: ByrealPerformanceOptions = {}): Promise<PositionPerformanceResult | null> {
  const started = Date.now();
  const signal = options.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(PERFORMANCE_READ_TIMEOUT_MS)])
    : AbortSignal.timeout(PERFORMANCE_READ_TIMEOUT_MS);
  const connection = options.connection ?? rpcConnection(undefined, { signal });
  const snapshot = await readSnapshot(positionMint, connection);
  if (!snapshot) return null;
  const accountsMs = Date.now() - started;
  const maxSignatures = capMaxSignatures(options.maxSignatures);
  const nowSeconds = options.nowSeconds ?? Math.floor(Date.now() / 1000);
  const fetcher = options.fetcher ?? fetch;
  const provider = options.provider ?? rpcProvider();
  const { pool } = snapshot;
  const context: PositionEventContext = {
    positionMint, positionAccount: snapshot.positionAccount, poolId: snapshot.poolId,
    mintA: pool.mint0, mintB: pool.mint1, vaultA: pool.vault0, vaultB: pool.vault1,
  };
  const [fetched, ownsNft] = await Promise.all([
    options.skipHistory ? Promise.resolve(skippedPositionHistory())
      : fetchPositionHistoryTransactions({ address: new PublicKey(snapshot.positionAccount), maxSignatures, connection, provider, fallbackConnection: options.fallbackConnection }),
    options.wallet ? walletHoldsNft(connection, options.wallet, positionMint) : Promise.resolve(null),
  ]);
  const history: PositionHistoryEvent[] = toChronological(fetched.items).flatMap((item) => {
    if (item.err) return [];
    const events = parseByrealPositionCashflowEvents(item.logMessages, item.parsedTransaction, context);
    return events.length ? [{ signature: item.signature, blockTime: item.blockTime, slot: item.slot, events }] : [];
  });
  const cashflows = aggregateCashflowsForPosition(history.flatMap((item) => item.events), positionMint, snapshot.poolId);
  const opened = history.find((item) => item.events.some((event) => event.kind === "open"));
  const openedAt = opened?.blockTime ?? null;
  const holdingSeconds = openedAt !== null && openedAt > 0 ? Math.max(0, nowSeconds - openedAt) : 0;

  const priced = await priceAndLabel({
    a: { mint: pool.mint0, decimals: snapshot.decimalsA, hint: snapshot.mintHints.a },
    b: { mint: pool.mint1, decimals: snapshot.decimalsB, hint: snapshot.mintHints.b },
    poolPriceBPerA: onChainPriceBPerA(pool.sqrtPriceX64, snapshot.decimalsA, snapshot.decimalsB),
    nowMs: nowSeconds * 1000, skipPricing: options.skipPricing, fetcher, jupiterApiKey: options.jupiterApiKey,
    logContext: { protocol: BYREAL_PROTOCOL, poolId: snapshot.poolId, positionMint },
  });
  const { pricing, quotes, pricingMs } = priced;
  const sides = {
    deposited: { a: cashflows.depositedA, b: cashflows.depositedB },
    withdrawnPrincipal: { a: cashflows.withdrawnPrincipalA, b: cashflows.withdrawnPrincipalB },
    feesCollected: { a: cashflows.feesCollectedA, b: cashflows.feesCollectedB },
    liquidityAmounts: snapshot.amounts,
    uncollectedFees: snapshot.uncollected,
  };
  const capitalTimeline = capitalTimelineFromHistory({ history, positionMint, poolId: snapshot.poolId,
    openedAt, evaluatedAt: nowSeconds, liquidityEmpty: snapshot.amounts.a === 0n && snapshot.amounts.b === 0n });
  const metrics = computePositionPerformance({ ...sides, holdingSeconds, capitalTimeline,
    usdPerRawUnitA: pricing.usdPerRawUnitA, usdPerRawUnitB: pricing.usdPerRawUnitB,
    decimalsA: snapshot.decimalsA, decimalsB: snapshot.decimalsB });

  const metadataStarted = Date.now();
  const spec = allowlisted(snapshot.poolId)!;
  const { symbolA, symbolB } = await resolveSymbols({
    mintA: pool.mint0, mintB: pool.mint1, fetcher, jupiterApiKey: options.jupiterApiKey,
    initialA: spec.symbolA, initialB: spec.symbolB, metadata: "prefer",
  });
  const wrap = matchWrapPairShape(symbolA ?? "", symbolB ?? "");
  const sameAssetWrap = wrap.matched === true;
  const tokenNative = computeTokenNativeMetrics({
    ...sides, holdingDays: metrics.holdingDays, capitalTimeline, decimalsA: snapshot.decimalsA, decimalsB: snapshot.decimalsB,
    tickCurrent: pool.tickCurrent, symbolA, symbolB, sameAssetWrap,
    wrapKind: sameAssetWrap ? wrap.wrapKind : null, wrappedSide: sameAssetWrap ? wrap.wrappedSide : null,
    plainSymbol: sameAssetWrap ? wrap.plainSymbol : null, wrappedSymbol: sameAssetWrap ? wrap.wrappedSymbol : null,
  });

  const incomplete = fetched.truncated || !opened;
  return assemblePerformanceResult({
    identity: {
      wallet: options.wallet ?? null, ownsNft, positionMint, positionAccount: snapshot.positionAccount, poolId: snapshot.poolId,
      mintA: pool.mint0, mintB: pool.mint1, decimalsA: snapshot.decimalsA, decimalsB: snapshot.decimalsB,
      tickLower: snapshot.position.tickLower, tickUpper: snapshot.position.tickUpper, tickCurrent: pool.tickCurrent,
      rangeSide: snapshot.rangeSide, liquidity: snapshot.position.liquidity.toString(), openedAt, evaluatedAt: nowSeconds,
      signatureCount: fetched.signatureCount, truncated: fetched.truncated, maxSignatures, history,
      cashflows: {
        depositedA: cashflows.depositedA.toString(), depositedB: cashflows.depositedB.toString(),
        withdrawnPrincipalA: cashflows.withdrawnPrincipalA.toString(), withdrawnPrincipalB: cashflows.withdrawnPrincipalB.toString(),
        feesCollectedA: cashflows.feesCollectedA.toString(), feesCollectedB: cashflows.feesCollectedB.toString(),
        openCount: cashflows.openCount, increaseCount: cashflows.increaseCount, decreaseCount: cashflows.decreaseCount,
      },
    },
    metrics, tokenNative, quotes, pricing, incomplete,
    incompleteMessage: "Position history is incomplete; return percentages are unavailable until the full history is available.",
    extraAssumptions: ["Byreal: fees are collected by claim or withdraw (a decrease); rewards are not included."],
    stockIncomplete: incomplete, skipPricing: options.skipPricing, fetcher, signal,
    uncollectedFees: snapshot.uncollected, historyFetch: fetched.metric, started, accountsMs, pricingMs, metadataStarted,
  });
}
