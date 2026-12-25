import "server-only";

import { parseAbi, type PublicClient } from "viem";
import {
  BASE_RANGE_PRESETS, isAerodromePool, isV4Pool, UNISWAP_V4_STATE_VIEW, type BasePool,
} from "@sofinance/engine/protocols/base-cl";
import { buildLiquidityBins, windowBounds, type LiquidityBin } from "@/lib/range-apr/liquidity-bins";
import { basePublicClient } from "./pool-state";
import { compressTick, ticksInWord } from "./tvl-history/reserves";

/** Same window floor as Solana CLMM range APR: at least ±300 raw ticks and ±6 bins. */
const WINDOW_MIN_TICKS = 300;
const WINDOW_MIN_BINS = 6;

function halfWindowBinsFor(tickSpacing: number): number {
  return Math.max(WINDOW_MIN_BINS, Math.ceil(WINDOW_MIN_TICKS / tickSpacing));
}

/** Match the Base market / hourly-candle cache. */
export const BASE_LIQUIDITY_CACHE_MS = 30 * 60_000;

const WIDE_PRESET_STEPS = BASE_RANGE_PRESETS.find((preset) => preset.id === "wide")?.steps ?? 40;

const V3_POOL_ABI = parseAbi([
  "function liquidity() view returns (uint128)",
  "function tickBitmap(int16 wordPosition) view returns (uint256)",
  "function ticks(int24 tick) view returns (uint128 liquidityGross, int128 liquidityNet, uint256 feeGrowthOutside0X128, uint256 feeGrowthOutside1X128, int56 tickCumulativeOutside, uint160 secondsPerLiquidityOutsideX128, uint32 secondsOutside, bool initialized)",
]);

/** Aerodrome Slipstream `ticks(int24)` returns 10 words. Word 1 is `liquidityNet`. */
export const AERODROME_TICKS_ABI = parseAbi([
  "function liquidity() view returns (uint128)",
  "function tickBitmap(int16 wordPosition) view returns (uint256)",
  "function ticks(int24 tick) view returns (uint128 liquidityGross, int256 liquidityNet, int256 stakedLiquidityNet, uint256 feeGrowthOutside0X128, uint256 feeGrowthOutside1X128, uint256 rewardGrowthOutsideX128, int56 tickCumulativeOutside, uint160 secondsPerLiquidityOutsideX128, uint32 secondsOutside, bool initialized)",
]);

const STATE_VIEW_ABI = parseAbi([
  "function getLiquidity(bytes32 poolId) view returns (uint128 liquidity)",
  "function getTickBitmap(bytes32 poolId, int16 tick) view returns (uint256 tickBitmap)",
  "function getTickLiquidity(bytes32 poolId, int24 tick) view returns (uint128 liquidityGross, int128 liquidityNet)",
]);

export type BasePoolLiquidity = {
  tickCurrent: number;
  poolLiquidity: bigint;
  bins: LiquidityBin[];
  halfWindowBins: number;
};

type CacheRow = { at: number; value: BasePoolLiquidity };
const cache = new Map<string, CacheRow>();

type Reader = (pool: BasePool, tickCurrent: number, extra?: TickWindowExtra) => Promise<BasePoolLiquidity>;
let override: Reader | null = null;

export type TickWindowExtra = { lowTick?: number; highTick?: number };

/** Tests pin a liquidity snapshot. Production reads the chain. */
export function setBasePoolLiquidityReader(reader: Reader | null): void {
  override = reader;
}

export function resetBasePoolLiquidityForTests(): void {
  cache.clear();
  override = null;
}

/**
 * Decode one ABI word as a signed 256-bit integer.
 *
 * Aerodrome `ticks()` ABI-encodes `liquidityNet` as a 32-byte word. Taking the low 128 bits as
 * unsigned (or as uint128) turns a negative net into a huge positive and inverts the tick walk.
 */
export function decodeSignedLiquidityNetWord(word: string | bigint): bigint {
  const value = typeof word === "bigint" ? word : BigInt(word.startsWith("0x") ? word : `0x${word}`);
  return BigInt.asIntN(256, value);
}

/** Decode Aerodrome `ticks(int24)` return data. Word 1 is `liquidityNet`. */
export function decodeAerodromeTicksReturn(data: `0x${string}`): { liquidityGross: bigint; liquidityNet: bigint; initialized: boolean } {
  const hex = data.startsWith("0x") ? data.slice(2) : data;
  if (hex.length < 64 * 10) throw new Error("Aerodrome ticks() return is shorter than 10 words");
  const word = (index: number) => hex.slice(index * 64, (index + 1) * 64);
  return {
    liquidityGross: BigInt(`0x${word(0)}`),
    liquidityNet: decodeSignedLiquidityNetWord(word(1)),
    initialized: BigInt(`0x${word(9)}`) !== 0n,
  };
}

export function halfWindowBinsForBase(tickSpacing: number, tickCurrent: number, extra?: TickWindowExtra): number {
  const wide = Math.max(WIDE_PRESET_STEPS, halfWindowBinsFor(tickSpacing));
  if (extra?.lowTick === undefined && extra?.highTick === undefined) return wide;
  const currentBin = Math.floor(tickCurrent / tickSpacing);
  const lowBin = extra.lowTick === undefined ? currentBin : Math.floor(extra.lowTick / tickSpacing);
  const highBin = extra.highTick === undefined ? currentBin : Math.floor(extra.highTick / tickSpacing);
  return Math.max(wide, currentBin - lowBin, highBin - currentBin);
}

function bitmapWordsForWindow(firstTick: number, endTick: number, spacing: number): number[] {
  const first = compressTick(firstTick, spacing) >> 8;
  const last = compressTick(endTick - 1, spacing) >> 8;
  const words: number[] = [];
  for (let word = first; word <= last; word += 1) words.push(word);
  return words;
}

async function readInitializedNets(
  client: PublicClient, pool: BasePool, ticks: readonly number[],
): Promise<Map<number, bigint>> {
  const nets = new Map<number, bigint>();
  if (!ticks.length) return nets;
  if (isV4Pool(pool)) {
    const rows = await client.multicall({
      allowFailure: false,
      contracts: ticks.map((tick) => ({
        address: UNISWAP_V4_STATE_VIEW, abi: STATE_VIEW_ABI, functionName: "getTickLiquidity" as const,
        args: [pool.poolId as `0x${string}`, tick],
      })),
    });
    ticks.forEach((tick, index) => nets.set(tick, rows[index]![1]));
    return nets;
  }
  const abi = isAerodromePool(pool) ? AERODROME_TICKS_ABI : V3_POOL_ABI;
  const rows = await client.multicall({
    allowFailure: false,
    contracts: ticks.map((tick) => ({
      address: pool.poolId as `0x${string}`, abi, functionName: "ticks" as const, args: [tick],
    })),
  });
  ticks.forEach((tick, index) => {
    const row = rows[index]!;
    const liquidityNet = isAerodromePool(pool)
      ? decodeSignedLiquidityNetWord(row[1] as bigint)
      : (row[1] as bigint);
    nets.set(tick, liquidityNet);
  });
  return nets;
}

async function readBitmaps(client: PublicClient, pool: BasePool, words: readonly number[]): Promise<bigint[]> {
  if (!words.length) return [];
  if (isV4Pool(pool)) {
    return await client.multicall({
      allowFailure: false,
      contracts: words.map((word) => ({
        address: UNISWAP_V4_STATE_VIEW, abi: STATE_VIEW_ABI, functionName: "getTickBitmap" as const,
        args: [pool.poolId as `0x${string}`, word],
      })),
    }) as bigint[];
  }
  const abi = isAerodromePool(pool) ? AERODROME_TICKS_ABI : V3_POOL_ABI;
  return await client.multicall({
    allowFailure: false,
    contracts: words.map((word) => ({
      address: pool.poolId as `0x${string}`, abi, functionName: "tickBitmap" as const, args: [word],
    })),
  }) as bigint[];
}

async function readPoolLiquidityAmount(client: PublicClient, pool: BasePool): Promise<bigint> {
  if (isV4Pool(pool)) {
    return client.readContract({
      address: UNISWAP_V4_STATE_VIEW, abi: STATE_VIEW_ABI, functionName: "getLiquidity",
      args: [pool.poolId as `0x${string}`],
    });
  }
  const abi = isAerodromePool(pool) ? AERODROME_TICKS_ABI : V3_POOL_ABI;
  return client.readContract({ address: pool.poolId as `0x${string}`, abi, functionName: "liquidity" });
}

/**
 * On-chain tick liquidity around `tickCurrent`, as the shared `LiquidityBin[]` shape.
 * Throws when any required call fails: a partial book is never turned into bins.
 */
export async function readBasePoolLiquidity(
  pool: BasePool, tickCurrent: number, extra?: TickWindowExtra, now = Date.now(),
): Promise<BasePoolLiquidity> {
  if (override) return override(pool, tickCurrent, extra);
  const key = `${pool.poolId.toLowerCase()}:${tickCurrent}:${extra?.lowTick ?? ""}:${extra?.highTick ?? ""}`;
  const hit = cache.get(key);
  if (hit && now - hit.at < BASE_LIQUIDITY_CACHE_MS) return hit.value;
  const client = basePublicClient() as PublicClient;
  const spacing = pool.tickSpacing;
  const halfWindowBins = halfWindowBinsForBase(spacing, tickCurrent, extra);
  const { firstTick, endTick } = windowBounds(tickCurrent, spacing, halfWindowBins);
  const words = bitmapWordsForWindow(firstTick, endTick, spacing);
  const [poolLiquidity, bitmaps] = await Promise.all([
    readPoolLiquidityAmount(client, pool),
    readBitmaps(client, pool, words),
  ]);
  const initialized = words.flatMap((word, index) => ticksInWord(word, bitmaps[index]!, spacing))
    .filter((tick) => tick >= firstTick && tick < endTick);
  const liquidityNet = await readInitializedNets(client, pool, initialized);
  const value: BasePoolLiquidity = {
    tickCurrent,
    poolLiquidity,
    halfWindowBins,
    bins: buildLiquidityBins({
      tickCurrent, tickSpacing: spacing, poolLiquidity, liquidityNet, halfWindowBins,
    }),
  };
  cache.set(key, { at: now, value });
  return value;
}
