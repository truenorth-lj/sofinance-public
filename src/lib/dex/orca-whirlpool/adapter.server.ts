import "@/lib/engine-host";
import "server-only";

import { PublicKey, type Connection } from "@solana/web3.js";
import { rpcConnection } from "@sofinance/engine/rpc";
import { isJupiterUpstreamError, asJupiterUserError } from "@sofinance/engine/jupiter";
import { readSwapFeeConfig, type SwapFeeConfig } from "@sofinance/engine/swap/fee";
import {
  getOrcaPositionPerformance, listOrcaPositions, ORCA_POOL_NOT_SUPPORTED, readOrcaPosition, type OrcaPerformanceOptions, type OrcaPositionSnapshot,
  type OrcaReadOptions,
} from "@/lib/dex/orca-whirlpool/positions";
import { withSharedAccountReads } from "@/lib/portfolio/account-batch";
import { priceAtTick } from "@/lib/unified-positions/range";
import { positionKey, type PositionKey, type RangeStatus, type UnifiedPosition } from "@/lib/unified-positions/model";
import type { DexAdapter, DexDepositInput, OpenQuote, OpenRanges, OpenRequest, PerformanceReadOptions, PositionPerformance, StepContext, StepResult, WithdrawRequest } from "../adapter";
import type { DexDescriptor, FeePolicy } from "../types";
import { depositIntermediateRentAllowance } from "../solana-step.server";
import {
  assertEmptyOrcaPosition, buildOrcaCloseRefund, buildOrcaDeposit, buildOrcaSetup, orcaOpenPresets, orcaOpenRent, orcaQuotedRange,
  orcaRequestRange, ownerOrcaTokenAccountsExist, planOrcaDeposit, readOrcaPool, readOwnedOrcaPosition, type OrcaOpenDeps,
} from "./open.server";
import { solanaOpenSolParts } from "../solana-open.server";
import { buildOrcaAdd, buildOrcaClaim, buildOrcaCompound, buildOrcaWithdraw } from "./manage.server";
import { DexError, DexUnsupportedError } from "../errors";
import { bpsFeeStrategy } from "../fees";
import { positionPerformanceOf } from "../performance-report";
import { orcaWhirlpoolDescriptor } from "./descriptor";

/** What an Orca `UnifiedPosition.native` carries: the position NFT, its PDA, pool and ticks. */
type OrcaWhirlpoolNative = {
  positionMint: string; positionAccount: string; poolId: string; mintA: string; mintB: string;
  tickLower: number; tickUpper: number; tickCurrent: number; tickSpacing: number; liquidity: string;
};

type OrcaWhirlpoolAdapterOptions = {
  connection?: () => Connection;
  /** Reads a position's performance report (default `getOrcaPositionPerformance`: chain history + Jupiter prices). */
  readPerformance?: typeof getOrcaPositionPerformance;
  feeConfig?: () => SwapFeeConfig;
  /** The descriptor to serve (default `orcaWhirlpoolDescriptor`; tests pass `orcaWhirlpoolDescriptorFor(true)`). */
  descriptor?: DexDescriptor;
  /** Overrides the descriptor's fee policy (tests / local setups that want no fee). A charging policy without a fee wallet is refused. */
  feePolicy?: FeePolicy;
};

/** Codes a quote reports as `blockedReason` (the open is understood but not allowed); the rest are thrown. */
const QUOTE_BLOCKING = new Set(["UNSUPPORTED", "TOKEN_RESTRICTED", "RANGE_UNSUPPORTED", "NEEDS_NEW_SHARED_ACCOUNT", "INPUT_TOKEN_UNSUPPORTED"]);

const SOURCE = orcaWhirlpoolDescriptor.id;
const KEY_PREFIX = `${SOURCE}:`;
const STATUS: Record<"inside" | "below" | "above", RangeStatus> = { inside: "in", below: "below", above: "above" };
/** Snapshot reads in flight while listing (each is 2 RPC calls). */
const LIST_READ_CONCURRENCY = 4;

/** Never echo an RPC or API URL (they can carry keys) inside an error message. */
const scrub = (message: string) => message.replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, "[endpoint]");

function toOrcaDexError(error: unknown): unknown {
  if (error instanceof DexError) return error;
  // The Jupiter browser relay collects missing responses from this throw; it must pass through unchanged.
  if (error instanceof Error && error.name === "JupiterRelayMissingError") return error;
  if (error instanceof Error && error.name === "SwapFeeAccountMissingError") return new DexError("INPUT_TOKEN_UNSUPPORTED", error.message);
  if (isJupiterUpstreamError(error)) return new DexError("UPSTREAM", asJupiterUserError(error).message);
  if (error instanceof Error && error.message === ORCA_POOL_NOT_SUPPORTED) return new DexError("UNSUPPORTED", error.message);
  const message = error instanceof Error ? error.message : String(error);
  return new DexError("UPSTREAM", scrub(`The Orca request could not be completed: ${message}`));
}

async function guarded<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    throw toOrcaDexError(error);
  }
}

/** An Orca position key names the position NFT mint (like Raydium), not the position account. */
function nativeIdOf(key: PositionKey) {
  if (!key.startsWith(KEY_PREFIX)) throw new DexError("INVALID_REQUEST", "That position key is not an Orca position.");
  try {
    return new PublicKey(key.slice(KEY_PREFIX.length)).toBase58();
  } catch {
    throw new DexError("INVALID_REQUEST", "That Orca position key is not a valid Solana address.");
  }
}

/** The unified row from a live snapshot: range in token B per token A (UI units), holdings and unclaimed fees raw. */
function unified(snapshot: OrcaPositionSnapshot): UnifiedPosition<OrcaWhirlpoolNative> {
  const { position, pool, decimalsA, decimalsB } = snapshot;
  const price = (tick: number) => priceAtTick(tick, decimalsA, decimalsB);
  const native: OrcaWhirlpoolNative = {
    positionMint: snapshot.positionMint, positionAccount: snapshot.positionAccount, poolId: snapshot.poolId,
    mintA: pool.tokenMintA, mintB: pool.tokenMintB, tickLower: position.tickLowerIndex, tickUpper: position.tickUpperIndex,
    tickCurrent: pool.tickCurrentIndex, tickSpacing: pool.tickSpacing, liquidity: position.liquidity.toString(),
  };
  return {
    key: positionKey(SOURCE, snapshot.positionMint), source: SOURCE, chain: "solana", nativeId: snapshot.positionMint, poolId: snapshot.poolId,
    tokenA: { id: pool.tokenMintA, symbol: null, decimals: decimalsA },
    tokenB: { id: pool.tokenMintB, symbol: null, decimals: decimalsB },
    range: { mode: "price", lower: price(position.tickLowerIndex), upper: price(position.tickUpperIndex), current: price(pool.tickCurrentIndex) },
    rangeStatus: STATUS[snapshot.rangeSide],
    liquidity: native.liquidity,
    holdings: {
      liquidityRaw: { a: snapshot.amounts.a.toString(), b: snapshot.amounts.b.toString() },
      unclaimedFeesRaw: { a: snapshot.uncollected.a.toString(), b: snapshot.uncollected.b.toString() },
    },
    native,
  };
}

async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      out[index] = await fn(items[index]!);
    }
  }));
  return out;
}

/**
 * Orca Whirlpool adapter: My positions (the wallet's position NFTs in the curated pools, found on chain like Raydium),
 * the Performance tab, and open / add / withdraw / claim / compound / recovery (open.server.ts, manage.server.ts).
 * It reads and prepares only: nothing here signs or sends.
 */
function singleStep(context: StepContext, what: string) {
  if (context.step !== 1) throw new DexError("INVALID_REQUEST", `${what} is a single step; step ${context.step} does not exist.`);
}

function cosignerOf(request: OpenRequest) {
  if (!request.cosigner) throw new DexError("INVALID_REQUEST", "Opening an Orca position needs the public key of a fresh position NFT mint created in your browser.");
  let cosigner: string;
  try {
    cosigner = new PublicKey(request.cosigner).toBase58();
  } catch {
    throw new DexError("INVALID_REQUEST", "The position key is not a valid Solana address.");
  }
  if (cosigner === request.owner) throw new DexError("INVALID_REQUEST", "The position key must be a fresh keypair, not your wallet.");
  return cosigner;
}

const solText = (lamports: bigint) => (Number(lamports) / 1e9).toFixed(4);
const createdList = (items: { mint: string; rentLamports: bigint }[]) =>
  (items.length ? { createsTokenAccounts: items.map((item) => ({ mint: item.mint, rentLamports: item.rentLamports.toString() })) } : {});

export function createOrcaWhirlpoolAdapter(options: OrcaWhirlpoolAdapterOptions = {}): DexAdapter<OrcaWhirlpoolNative> {
  const descriptor = options.descriptor ?? orcaWhirlpoolDescriptor;
  const connectionOf = () => (options.connection ?? rpcConnection)();
  const fees = bpsFeeStrategy(options.feePolicy ?? descriptor.meta.feePolicy);
  /** Money ops follow the descriptor: read-only (production until LJ signs off) refuses before any read. */
  const allowed = (capability: { supported: boolean }) => (capability.supported ? Promise.resolve() : Promise.reject(new DexUnsupportedError()));
  const caps = descriptor.capabilities;
  const deps = (): OrcaOpenDeps => ({ connection: connectionOf(), fees, feeConfig: options.feeConfig ?? readSwapFeeConfig });
  const price = (decimalsA: number, decimalsB: number) => (tick: number) => priceAtTick(tick, decimalsA, decimalsB);

  async function quote(request: OpenRequest): Promise<OpenQuote> {
    const d = deps();
    let quoted: ReturnType<typeof orcaQuotedRange> | undefined;
    try {
      const pool = await readOrcaPool(d, request.poolId);
      const range = orcaRequestRange(request, pool);
      quoted = orcaQuotedRange(pool, range.tickLower, range.tickUpper, price(pool.decimalsA, pool.decimalsB));
      const plan = await planOrcaDeposit(d, request, pool, range);
      // Same figure the setup step caps its simulated SOL debit with (orcaOpenRent), so quote and cap agree.
      const [rent, allowance] = await Promise.all([
        ownerOrcaTokenAccountsExist(d.connection, pool, request.owner).then((exists) => orcaOpenRent(d.connection, pool, exists)),
        depositIntermediateRentAllowance(d.connection),
      ]);
      const parts = solanaOpenSolParts(rent.totalLamports, allowance);
      return {
        poolId: request.poolId, ...quoted, steps: 2,
        rent: { refundableLamports: rent.positionLamports.toString(), nonRefundableLamports: "0", tokenAccountLamports: rent.tokenAccountLamports.toString() },
        platformFeeRaw: plan.platformFeeRaw.toString(),
        sol: { networkFeeLamports: parts.networkFeeLamports.toString(), swapAccountsLamports: parts.swapAccountsLamports.toString(), reserveLamports: parts.reserveLamports.toString() },
      };
    } catch (error) {
      if (!(error instanceof DexError) || !QUOTE_BLOCKING.has(error.code)) throw error;
      return {
        poolId: request.poolId, ...(quoted ?? { range: { lowerPrice: 0, upperPrice: 0, units: 0 } }), steps: 2,
        rent: { refundableLamports: "0", nonRefundableLamports: "0" }, platformFeeRaw: "0", blockedReason: error.message,
      };
    }
  }

  async function open(request: OpenRequest, context: StepContext): Promise<StepResult> {
    const d = deps();
    if (context.step === 1) {
      const positionMint = cosignerOf(request);
      const pool = await readOrcaPool(d, request.poolId);
      const plan = await planOrcaDeposit(d, request, pool, orcaRequestRange(request, pool));
      const { rent, ...built } = await buildOrcaSetup(d, plan, request.owner, positionMint);
      return {
        step: 1, of: 2, label: "Create the position (step 1 of 2)", done: false, planToken: positionMint,
        prepared: { kind: "solana-tx", ...built, cosignRef: positionMint, positionMint },
        ...createdList(rent.tokenAccounts),
      };
    }
    if (context.step === 2) {
      const token = context.planToken ?? request.cosigner;
      if (!token) throw new DexError("INVALID_REQUEST", "Step 2 of 2 needs the position created in step 1.");
      const positionMint = cosignerOf({ ...request, cosigner: token });
      const pool = await readOrcaPool(d, request.poolId);
      // The range comes from the position step 1 created, not from the request (the price may have moved).
      const owned = await readOwnedOrcaPosition(d.connection, positionMint, request.owner, pool.poolId);
      assertEmptyOrcaPosition(owned.position);
      const plan = await planOrcaDeposit(d, request, pool, { tickLower: owned.position.tickLowerIndex, tickUpper: owned.position.tickUpperIndex });
      const built = await buildOrcaDeposit(d, plan, request.owner, positionMint);
      return { step: 2, of: 2, label: "Deposit into the position (step 2 of 2)", done: true, prepared: { kind: "solana-tx", ...built, positionMint } };
    }
    throw new DexError("INVALID_REQUEST", `An Orca open has 2 steps; step ${context.step} does not exist.`);
  }

  return Object.freeze({
    descriptor,
    fees,
    listPositions: (owner: string) => guarded(async () => {
      const connection = connectionOf() as unknown as NonNullable<OrcaReadOptions["connection"]>;
      const rows = await listOrcaPositions(owner, { connection });
      // One live snapshot per position (decimals, token amounts, unclaimed fees); a failed read fails the list.
      const snapshots = await mapLimit(rows, LIST_READ_CONCURRENCY, async (row) => {
        const read = await readOrcaPosition(row.positionMint, { connection });
        if (!read) throw new DexError("UPSTREAM", "An Orca position changed while it was being read. Try again.");
        return read.snapshot;
      });
      return snapshots.map(unified);
    }),
    readPosition: (key: PositionKey) => guarded(async () => {
      const read = await readOrcaPosition(nativeIdOf(key), { connection: connectionOf() as unknown as NonNullable<OrcaReadOptions["connection"]> });
      return read ? unified(read.snapshot) : null;
    }),
    // The same report as MCP `position_get_performance` (cashflows from the position's own history, current prices).
    performance: (key: PositionKey, readOptions?: PerformanceReadOptions) => guarded(async (): Promise<PositionPerformance> => {
      const id = nativeIdOf(key);
      // Portfolio rows share one account batch; history and prices stay on the row's own connection.
      const connection = options.connection?.() ?? (readOptions?.accountReads
        ? withSharedAccountReads(readOptions.accountReads, rpcConnection(undefined, readOptions.signal ? { signal: readOptions.signal } : undefined), readOptions.signal)
        : undefined);
      const report = await (options.readPerformance ?? getOrcaPositionPerformance)(id, {
        ...(connection ? { connection: connection as unknown as NonNullable<OrcaPerformanceOptions["connection"]> } : {}),
      });
      if (!report) throw new DexError("POSITION_NOT_FOUND", "No Orca position exists for that NFT.");
      return positionPerformanceOf(key, report);
    }),
    quoteOpen: (request: OpenRequest) => allowed(caps.open).then(() => guarded(() => quote(request))),
    // On-chain only (pool + both mints): works when the APR feed is down, so opening never depends on it.
    openRanges: (poolId: string) => allowed(caps.open).then(() => guarded(async (): Promise<OpenRanges> => {
      const pool = await readOrcaPool(deps(), poolId);
      const { tokenMintA, tokenMintB, tickCurrentIndex } = pool.whirlpool;
      return { poolId, decimals: { [tokenMintA]: pool.decimalsA, [tokenMintB]: pool.decimalsB }, presets: orcaOpenPresets(pool), currentUnit: tickCurrentIndex };
    })),
    previewWithdraw: () => Promise.reject(new DexUnsupportedError()),
    prepareOpen: (request: OpenRequest, context: StepContext) => allowed(caps.open).then(() => guarded(() => open(request, context))),
    prepareAdd: (key: PositionKey, owner: string, input: DexDepositInput, context: StepContext) => allowed(caps.deposit).then(() => guarded(async (): Promise<StepResult> => {
      singleStep(context, "Adding to an Orca position");
      const positionMint = nativeIdOf(key);
      const { createdTokenAccounts, ...built } = await buildOrcaAdd(deps(), positionMint, owner, input);
      return { step: 1, of: 1, label: "Add to the position", done: true, prepared: { kind: "solana-tx", ...built, positionMint }, ...createdList(createdTokenAccounts) };
    })),
    prepareWithdraw: (key: PositionKey, owner: string, request: WithdrawRequest, context: StepContext) => allowed(caps.withdraw).then(() => guarded(async (): Promise<StepResult> => {
      singleStep(context, "An Orca withdraw");
      const positionMint = nativeIdOf(key);
      const built = await buildOrcaWithdraw(deps(), positionMint, owner, request);
      const label = built.full
        ? `Withdraw everything, claim fees and close the position. Its rent (about ${solText(built.rentRefundLamports)} SOL) comes back to your wallet.`
        : `Withdraw ${(built.bps / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}% of the position. Unclaimed fees stay in the position.`;
      return {
        step: 1, of: 1, label, done: true, ...createdList(built.createdTokenAccounts),
        prepared: { kind: "solana-tx", transaction: built.transaction, lastValidBlockHeight: built.lastValidBlockHeight, positionMint },
      };
    })),
    prepareClaim: (key: PositionKey, owner: string, context: StepContext) => allowed(caps.claim).then(() => guarded(async (): Promise<StepResult> => {
      singleStep(context, "An Orca fee claim");
      const positionMint = nativeIdOf(key);
      const { createdTokenAccounts, ...built } = await buildOrcaClaim(deps(), positionMint, owner);
      return { step: 1, of: 1, label: "Claim unclaimed fees to your wallet", done: true, prepared: { kind: "solana-tx", ...built, positionMint }, ...createdList(createdTokenAccounts) };
    })),
    prepareCompound: (key: PositionKey, owner: string, context: StepContext) => allowed(caps.compound).then(() => guarded(async (): Promise<StepResult> => {
      singleStep(context, "An Orca compound");
      const positionMint = nativeIdOf(key);
      const built = await buildOrcaCompound(deps(), positionMint, owner);
      const label = built.swap
        ? "Claim the position's fees, swap part of them so they match the range, and add them back into it."
        : "Claim the position's fees and add them back into it.";
      return {
        step: 1, of: 1, label, done: true, walletLamports: built.walletLamports.toString(), ...createdList(built.createdTokenAccounts),
        prepared: { kind: "solana-tx", transaction: built.transaction, lastValidBlockHeight: built.lastValidBlockHeight, positionMint },
      };
    })),
    prepareRecovery: (key: PositionKey, owner: string, context: StepContext) => allowed(caps.open).then(() => guarded(async (): Promise<StepResult> => {
      if (context.step !== 1) throw new DexError("INVALID_REQUEST", "Closing an empty Orca position is a single step.");
      const positionMint = nativeIdOf(key);
      const built = await buildOrcaCloseRefund(deps(), positionMint, owner);
      return {
        step: 1, of: 1, label: "Close the empty position and get its rent back", done: true,
        prepared: { kind: "solana-tx", transaction: built.transaction, lastValidBlockHeight: built.lastValidBlockHeight, positionMint },
      };
    })),
  } satisfies DexAdapter<OrcaWhirlpoolNative>);
}
