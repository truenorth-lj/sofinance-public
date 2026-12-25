import "@/lib/engine-host";
import "server-only";

import { PublicKey, type Connection } from "@solana/web3.js";
import { decodeLbPair, decodeMintDecimals } from "@sofinance/engine/protocols/meteora/accounts";
import { METEORA_DLMM_PROGRAM_ID } from "@sofinance/engine/protocols/meteora/constants";
import { decodeMeteoraPosition, isMeteoraPositionAccount, meteoraPositionLiquidity, meteoraRangeSide } from "@sofinance/engine/protocols/meteora/position";
import { rpcConnection } from "@sofinance/engine/rpc";
import { getMeteoraPositionPerformance, listMeteoraPositions, type MeteoraPerformanceOptions, type MeteoraReadOptions } from "@/lib/dex/meteora-dlmm/positions";
import { withSharedAccountReads } from "@/lib/portfolio/account-batch";
import { positionKey, type PositionKey, type PositionHoldings, type RangeStatus, type UnifiedPosition } from "@/lib/unified-positions/model";
import type { DexAdapter, PerformanceReadOptions, PositionPerformance } from "../adapter";
import { DexError } from "../errors";
import { positionPerformanceOf } from "../performance-report";
import { meteoraBinUiPrice } from "./open.server";
import { guarded, nativeIdOf, SOURCE, type MeteoraAdapterContext, type MeteoraDlmmNative, type MeteoraPositionRow } from "./adapter-shared.server";

// Meteora position reads: My positions, one position, and the Performance tab.

const STATUS: Record<"inside" | "below" | "above", RangeStatus> = { inside: "in", below: "below", above: "above" };

function unified(row: MeteoraPositionRow, binStep: number, decimalsX: number, decimalsY: number,
  holdings: PositionHoldings = { liquidityRaw: null, unclaimedFeesRaw: null }): UnifiedPosition<MeteoraDlmmNative> {
  const price = (bin: number) => meteoraBinUiPrice(bin, binStep, decimalsX, decimalsY);
  return {
    key: positionKey(SOURCE, row.positionAccount), source: SOURCE, chain: "solana", nativeId: row.positionAccount, poolId: row.poolId,
    tokenA: { id: row.mintA, symbol: null, decimals: decimalsX },
    tokenB: { id: row.mintB, symbol: null, decimals: decimalsY },
    range: { mode: "price", lower: price(row.lowerBinId), upper: price(row.upperBinId + 1), current: price(row.activeBinId) },
    rangeStatus: STATUS[meteoraRangeSide(row.activeBinId, row.lowerBinId, row.upperBinId)],
    liquidity: row.liquidity, holdings,
    native: { ...row, binStep, tickSpacing: binStep, tickCurrent: row.activeBinId * binStep },
  };
}

async function decimalsFor(connection: Connection, mints: string[]) {
  const unique = [...new Set(mints)];
  const infos = await connection.getMultipleAccountsInfo(unique.map((mint) => new PublicKey(mint)), "confirmed");
  return new Map(unique.map((mint, index) => {
    const info = infos[index];
    if (!info) throw new DexError("UPSTREAM", `The token mint ${mint} was not found on chain.`);
    return [mint, decodeMintDecimals(info.data)] as const;
  }));
}

export function buildMeteoraReadMethods({ options, descriptor, deps, notYet }: MeteoraAdapterContext): Pick<DexAdapter<MeteoraDlmmNative>, "listPositions" | "readPosition" | "performance"> {
  return {
    listPositions: (owner: string) => guarded(async () => {
      const { connection, listedPool } = deps();
      // Same pool list as opening: the static allowlist plus the current RWA feed generation, and only the static
      // allowlist when the RWA store is off (fail closed). A store read error fails the whole list (never a partial one).
      const rows = await listMeteoraPositions(owner, { connection: connection as unknown as NonNullable<MeteoraReadOptions["connection"]>, listedPool });
      if (!rows.length) return [];
      const decimals = await decimalsFor(connection, rows.flatMap((row) => [row.mintA, row.mintB]));
      const poolIds = [...new Set(rows.map((row) => row.poolId))];
      const pools = await connection.getMultipleAccountsInfo(poolIds.map((id) => new PublicKey(id)), "confirmed");
      const binStep = new Map(poolIds.flatMap((id, index) => {
        const info = pools[index];
        return info ? [[id, decodeLbPair(info.data).binStep] as const] : [];
      }));
      // Close refund shown before a full withdraw: closing returns the position account's own lamports, so read them
      // (PM review of #289: not the rent-exempt minimum for its width, which misses any extra lamports). Best effort:
      // an unread account leaves the field out (the panel then says "rent" without an amount).
      const refunds = new Map<string, string>();
      try {
        const accounts = rows.map((row) => row.positionAccount);
        for (let start = 0; start < accounts.length; start += 100) {
          const slice = accounts.slice(start, start + 100);
          const infos = await connection.getMultipleAccountsInfo(slice.map((id) => new PublicKey(id)), "confirmed");
          slice.forEach((id, index) => { const info = infos[index]; if (info && info.lamports > 0) refunds.set(id, String(info.lamports)); });
        }
      } catch { /* left out */ }
      return rows.map((row) => {
        const step = binStep.get(row.poolId);
        if (step === undefined) throw new DexError("UPSTREAM", `The Meteora pool ${row.poolId} was not found on chain.`);
        const position = unified(row, step, decimals.get(row.mintA)!, decimals.get(row.mintB)!,
          { liquidityRaw: { ...row.amountsRaw }, unclaimedFeesRaw: { ...row.uncollectedFeesRaw } });
        const refund = refunds.get(row.positionAccount);
        return refund ? { ...position, closeRefundLamports: refund } : position;
      });
    }),
    readPosition: (key: PositionKey) => guarded(async () => {
      const id = nativeIdOf(key);
      const connection = deps().connection;
      const info = await connection.getAccountInfo(new PublicKey(id), "confirmed");
      if (!info || info.owner.toBase58() !== METEORA_DLMM_PROGRAM_ID || !isMeteoraPositionAccount(info.data)) return null;
      const position = decodeMeteoraPosition(info.data);
      const poolInfo = await connection.getAccountInfo(new PublicKey(position.lbPair), "confirmed");
      if (!poolInfo) throw new DexError("UPSTREAM", "The pool of this Meteora position was not found on chain.");
      const lbPair = decodeLbPair(poolInfo.data);
      const decimals = await decimalsFor(connection, [lbPair.tokenXMint, lbPair.tokenYMint]);
      return unified({
        positionAccount: id, poolId: position.lbPair, mintA: lbPair.tokenXMint, mintB: lbPair.tokenYMint,
        lowerBinId: position.lowerBinId, upperBinId: position.upperBinId, activeBinId: lbPair.activeId, liquidity: meteoraPositionLiquidity(position).toString(),
      }, lbPair.binStep, decimals.get(lbPair.tokenXMint)!, decimals.get(lbPair.tokenYMint)!);
    }),
    // PR9: the same report as /api/position-performance (cashflows from the position's own history, current prices),
    // for a position in a listed pool; the summary fields are lifted from its metrics.
    performance: (key: PositionKey, readOptions?: PerformanceReadOptions) => guarded(async (): Promise<PositionPerformance> => {
      if (!descriptor.capabilities.performance.supported) throw notYet(descriptor.capabilities.performance);
      const id = nativeIdOf(key);
      const { connection, listedPool } = deps();
      const rowConnection = readOptions?.signal && !options.connection ? rpcConnection(undefined, { signal: readOptions.signal }) : connection;
      // Portfolio rows share one account batch; history and prices stay on the row's own connection.
      const readConnection = readOptions?.accountReads && !options.connection
        ? withSharedAccountReads(readOptions.accountReads, rowConnection, readOptions.signal) : rowConnection;
      const report = await (options.readPerformance ?? getMeteoraPositionPerformance)(id, {
        connection: readConnection as unknown as NonNullable<MeteoraPerformanceOptions["connection"]>, listedPool,
        ...(readOptions?.signal ? { signal: readOptions.signal } : {}),
        ...(readOptions?.skipHistory ? { skipHistory: true } : {}),
      });
      if (!report) throw new DexError("POSITION_NOT_FOUND", "No Meteora position exists at that address.");
      return positionPerformanceOf(key, report);
    }),
  };
}
