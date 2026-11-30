import "@/lib/engine-host";
import "server-only";

import { PublicKey, type Connection } from "@solana/web3.js";
import { rpcConnection } from "@sofinance/engine/rpc";
import {
  getOrcaPositionPerformance, listOrcaPositions, ORCA_POOL_NOT_SUPPORTED, readOrcaPosition, type OrcaPerformanceOptions, type OrcaPositionSnapshot,
  type OrcaReadOptions,
} from "@/lib/orca-positions";
import { withSharedAccountReads } from "@/lib/portfolio/account-batch";
import { priceAtTick } from "@/lib/unified-positions/range";
import { positionKey, type PositionKey, type RangeStatus, type UnifiedPosition } from "@/lib/unified-positions/model";
import type { DexAdapter, PerformanceReadOptions, PositionPerformance } from "../adapter";
import { DexError, DexUnsupportedError } from "../errors";
import { bpsFeeStrategy } from "../fees";
import { positionPerformanceOf } from "../performance-report";
import { orcaWhirlpoolDescriptor } from "./descriptor";

/** What an Orca `UnifiedPosition.native` carries: the position NFT, its PDA, pool and ticks. */
export type OrcaWhirlpoolNative = {
  positionMint: string; positionAccount: string; poolId: string; mintA: string; mintB: string;
  tickLower: number; tickUpper: number; tickCurrent: number; liquidity: string;
};

export type OrcaWhirlpoolAdapterOptions = {
  connection?: () => Connection;
  /** Reads a position's performance report (default `getOrcaPositionPerformance`: chain history + Jupiter prices). */
  readPerformance?: typeof getOrcaPositionPerformance;
};

const SOURCE = orcaWhirlpoolDescriptor.id;
const KEY_PREFIX = `${SOURCE}:`;
const STATUS: Record<"inside" | "below" | "above", RangeStatus> = { inside: "in", below: "below", above: "above" };
/** Snapshot reads in flight while listing (each is 2 RPC calls). */
const LIST_READ_CONCURRENCY = 4;

/** Never echo an RPC or API URL (they can carry keys) inside an error message. */
const scrub = (message: string) => message.replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, "[endpoint]");

function toOrcaDexError(error: unknown): unknown {
  if (error instanceof DexError) return error;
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
    tickCurrent: pool.tickCurrentIndex, liquidity: position.liquidity.toString(),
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
 * Read-only Orca Whirlpool adapter: My positions (the wallet's position NFTs in the curated pools, found on chain
 * like Raydium) and the Performance tab. Every money method is unsupported: nothing is quoted, built, signed, or
 * sent. The module serves only the `positions` and `performance` ops through the generic route.
 */
export function createOrcaWhirlpoolAdapter(options: OrcaWhirlpoolAdapterOptions = {}): DexAdapter<OrcaWhirlpoolNative> {
  const descriptor = orcaWhirlpoolDescriptor;
  const connectionOf = () => (options.connection ?? rpcConnection)();
  const notYet = () => Promise.reject(new DexUnsupportedError());
  return Object.freeze({
    descriptor,
    fees: bpsFeeStrategy(descriptor.meta.feePolicy),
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
    quoteOpen: notYet,
    previewWithdraw: notYet,
    prepareOpen: notYet,
    prepareAdd: notYet,
    prepareWithdraw: notYet,
    prepareClaim: notYet,
    prepareCompound: notYet,
  });
}
