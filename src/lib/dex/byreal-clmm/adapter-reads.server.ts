import "@/lib/engine-host";
import "server-only";

import { PublicKey } from "@solana/web3.js";
import { rpcConnection } from "@sofinance/engine/rpc";
import { isByrealPersonalPosition, decodeByrealPersonalPosition } from "@sofinance/engine/protocols/byreal/layout";
import { byrealPersonalPositionPda } from "@sofinance/engine/protocols/byreal/pda";
import { BYREAL_CLMM_PROGRAM_ID } from "@sofinance/engine/protocols/byreal/constants";
import { withSharedAccountReads } from "@/lib/portfolio/account-batch";
import { logSafeError } from "@/lib/safe-error-log";
import { priceAtTick } from "@/lib/unified-positions/range";
import { positionKey, type PositionKey, type RangeStatus, type UnifiedPosition } from "@/lib/unified-positions/model";
import type { DexAdapter, PerformanceReadOptions, PositionPerformance } from "../adapter";
import { DexError } from "../errors";
import { positionPerformanceOf } from "../performance-report";
import { byrealPositionAmounts, byrealPositionSide, listByrealPositions, readByrealUncollectedFees, type ByrealPositionRow } from "./positions.server";
import { readByrealPool, type ByrealPoolSnapshot } from "./open.server";
import { getByrealPositionPerformance, type ByrealPerformanceOptions } from "./position-reads.server";
import { guarded, nativeIdOf, SOURCE, type ByrealAdapterContext, type ByrealClmmNative } from "./adapter-shared.server";

// Byreal position reads: My positions, one position, and the Performance tab.

const STATUS: Record<"inside" | "below" | "above", RangeStatus> = { inside: "in", below: "below", above: "above" };

type ByrealFees = { a: bigint; b: bigint };

/**
 * The fees for one listed row, or null when they cannot be read (a boundary tick array or tick is missing or the RPC read
 * failed). One unreadable row must not take the whole list down: it shows unreadable fees and Compound all skips it, while
 * the rest of the wallet's positions keep their figures. Nothing is guessed, and a single-position read still throws.
 */
async function listedFees(connection: Parameters<typeof readByrealUncollectedFees>[0], pool: ByrealPoolSnapshot, row: ByrealPositionRow): Promise<ByrealFees | null> {
  try {
    return await readByrealUncollectedFees(connection, pool, row.position);
  } catch (error) {
    logSafeError("Byreal unclaimed fees unreadable for one position; listing it without fees", error);
    return null;
  }
}

function unified(row: ByrealPositionRow, pool: ByrealPoolSnapshot, fees: ByrealFees | null): UnifiedPosition<ByrealClmmNative> {
  const price = (tick: number) => priceAtTick(tick, pool.state.decimals0, pool.state.decimals1);
  const amounts = byrealPositionAmounts(row.position, pool.state.sqrtPriceX64);
  const native: ByrealClmmNative = {
    positionMint: row.positionMint, positionAccount: row.positionAccount, poolId: pool.poolId,
    mintA: pool.state.mint0, mintB: pool.state.mint1, tickLower: row.position.tickLower, tickUpper: row.position.tickUpper,
    tickCurrent: pool.state.tickCurrent, tickSpacing: pool.state.tickSpacing, liquidity: row.position.liquidity.toString(),
  };
  return {
    key: positionKey(SOURCE, row.positionMint), source: SOURCE, chain: "solana", nativeId: row.positionMint, poolId: pool.poolId,
    tokenA: { id: pool.state.mint0, symbol: pool.spec.symbolA, decimals: pool.state.decimals0 },
    tokenB: { id: pool.state.mint1, symbol: pool.spec.symbolB, decimals: pool.state.decimals1 },
    range: { mode: "price", lower: price(row.position.tickLower), upper: price(row.position.tickUpper), current: price(pool.state.tickCurrent) },
    rangeStatus: STATUS[byrealPositionSide(row.position, pool.state.sqrtPriceX64)],
    liquidity: native.liquidity,
    holdings: {
      liquidityRaw: { a: amounts.amount0.toString(), b: amounts.amount1.toString() },
      unclaimedFeesRaw: fees ? { a: fees.a.toString(), b: fees.b.toString() } : null,
    },
    native,
  };
}

export function buildByrealReadMethods({ options, connectionOf, deps }: ByrealAdapterContext): Pick<DexAdapter<ByrealClmmNative>, "listPositions" | "readPosition" | "performance"> {
  return {
    listPositions: (owner: string) => guarded(async () => {
      const connection = connectionOf();
      const rows = await listByrealPositions(owner, connection);
      const pools = new Map<string, ByrealPoolSnapshot>();
      const out = [];
      for (const row of rows) {
        const pool = pools.get(row.position.poolId) ?? await readByrealPool(deps(), row.position.poolId);
        pools.set(row.position.poolId, pool);
        out.push(unified(row, pool, await listedFees(connection, pool, row)));
      }
      return out;
    }),
    readPosition: (key: PositionKey) => guarded(async () => {
      const mint = nativeIdOf(key);
      const connection = connectionOf();
      const address = byrealPersonalPositionPda(new PublicKey(mint));
      const info = await connection.getAccountInfo(address, "confirmed");
      if (!info || info.owner.toBase58() !== BYREAL_CLMM_PROGRAM_ID || !isByrealPersonalPosition(info.data)) return null;
      const position = decodeByrealPersonalPosition(info.data);
      if (position.nftMint !== mint) return null;
      const pool = await readByrealPool(deps(), position.poolId);
      return unified({ positionMint: mint, positionAccount: address.toBase58(), position }, pool, await readByrealUncollectedFees(connection, pool, position));
    }),
    // The same report as MCP `position_get_performance` (cashflows from the position's own history, current prices).
    performance: (key: PositionKey, readOptions?: PerformanceReadOptions) => guarded(async (): Promise<PositionPerformance> => {
      const id = nativeIdOf(key);
      const connection = options.connection?.() ?? (readOptions?.accountReads
        ? withSharedAccountReads(readOptions.accountReads, rpcConnection(undefined, readOptions.signal ? { signal: readOptions.signal } : undefined), readOptions.signal)
        : undefined);
      const report = await (options.readPerformance ?? getByrealPositionPerformance)(id, {
        ...(connection ? { connection: connection as unknown as NonNullable<ByrealPerformanceOptions["connection"]> } : {}),
        ...(readOptions?.signal ? { signal: readOptions.signal } : {}),
        ...(readOptions?.skipHistory ? { skipHistory: true } : {}),
      });
      if (!report) throw new DexError("POSITION_NOT_FOUND", "No Byreal position exists for that NFT.");
      return positionPerformanceOf(key, report);
    }),
  };
}
