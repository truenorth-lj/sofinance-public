/**
 * Token reserves of a concentrated-liquidity pool from its initialized ticks.
 *
 * The same sweep serves Uniswap v3, Aerodrome Slipstream and Uniswap v4: sort the initialized ticks, add each tick's
 * `liquidityNet` going up, and price every liquidity band at the pool's `sqrtPriceX96`. The result is the principal held
 * by all positions (no uncollected fees), floor-rounded. Pure: no RPC, no env.
 */
import { sqrtPriceAtTick } from "@sofinance/engine/protocols/uniswap-v4/tick-math";

const Q96 = 1n << 96n;
export const MIN_TICK = -887272;
export const MAX_TICK = 887272;

export type InitializedTick = { tick: number; liquidityNet: bigint };
export type Reserves = { amount0: bigint; amount1: bigint; liquidityNow: bigint };

/** Floor division of a signed tick by the spacing (the compressed tick the bitmap is indexed by). */
export function compressTick(tick: number, spacing: number): number {
  return Math.floor(tick / spacing);
}

/** The bitmap word range that can hold any tick of a pool with this spacing. */
export function bitmapWordRange(spacing: number): { first: number; last: number } {
  return { first: compressTick(MIN_TICK, spacing) >> 8, last: compressTick(MAX_TICK, spacing) >> 8 };
}

/** Initialized ticks encoded in one bitmap word (bit i = compressed tick word*256+i). */
export function ticksInWord(word: number, bitmap: bigint, spacing: number): number[] {
  const ticks: number[] = [];
  if (bitmap === 0n) return ticks;
  for (let bit = 0; bit < 256; bit += 1) {
    if ((bitmap >> BigInt(bit)) & 1n) ticks.push((word * 256 + bit) * spacing);
  }
  return ticks;
}

function amountsInBand(liquidity: bigint, sqrtP: bigint, sqrtLower: bigint, sqrtUpper: bigint): { amount0: bigint; amount1: bigint } {
  if (liquidity <= 0n || sqrtUpper <= sqrtLower) return { amount0: 0n, amount1: 0n };
  if (sqrtP <= sqrtLower) return { amount0: (liquidity * Q96 * (sqrtUpper - sqrtLower)) / (sqrtUpper * sqrtLower), amount1: 0n };
  if (sqrtP >= sqrtUpper) return { amount0: 0n, amount1: (liquidity * (sqrtUpper - sqrtLower)) / Q96 };
  return {
    amount0: (liquidity * Q96 * (sqrtUpper - sqrtP)) / (sqrtUpper * sqrtP),
    amount1: (liquidity * (sqrtP - sqrtLower)) / Q96,
  };
}

/**
 * Sum the principal of every liquidity band. Throws when the net liquidity does not return to zero past the last
 * tick (a partial tick read must never become a TVL).
 */
export function reservesFromTicks(input: { sqrtPriceX96: bigint; currentTick: number; ticks: readonly InitializedTick[] }): Reserves {
  const sorted = [...input.ticks].sort((a, b) => a.tick - b.tick);
  let liquidity = 0n;
  let liquidityNow = 0n;
  let amount0 = 0n;
  let amount1 = 0n;
  for (let i = 0; i < sorted.length; i += 1) {
    const current = sorted[i]!;
    liquidity += current.liquidityNet;
    if (liquidity < 0n) throw new Error("Tick liquidity went negative: the tick set is incomplete");
    const next = sorted[i + 1];
    if (!next) break;
    if (current.tick <= input.currentTick && input.currentTick < next.tick) liquidityNow = liquidity;
    const band = amountsInBand(liquidity, input.sqrtPriceX96, sqrtPriceAtTick(current.tick), sqrtPriceAtTick(next.tick));
    amount0 += band.amount0;
    amount1 += band.amount1;
  }
  if (sorted.length && liquidity !== 0n) throw new Error("Tick liquidity does not net to zero: the tick set is incomplete");
  return { amount0, amount1, liquidityNow };
}
