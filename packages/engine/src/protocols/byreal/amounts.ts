import BN from "bn.js";
import { LiquidityMathUtil, TickUtil } from "@raydium-io/raydium-sdk-v2";
import { positionSide } from "../../quote-math";
import { BYREAL_MAX_TICK, BYREAL_MIN_TICK } from "./constants";

/**
 * Amount math for Byreal CLMM. The program is a Raydium CLMM fork, so prices and
 * liquidity use Raydium's Q64.64 tick math (it differs from Orca's in the low bits).
 * This file does not build Raydium instructions.
 */

const U64_MAX = (1n << 64n) - 1n;

export function byrealSqrtPriceAtTick(tick: number): bigint {
  if (!Number.isInteger(tick) || tick < BYREAL_MIN_TICK || tick > BYREAL_MAX_TICK) throw new Error("Byreal tick index out of range");
  return BigInt(TickUtil.getSqrtPriceAtTick(tick).toString());
}

export function byrealRangeSide(sqrtPriceX64: bigint, tickLower: number, tickUpper: number): "below" | "inside" | "above" {
  return positionSide(sqrtPriceX64, byrealSqrtPriceAtTick(tickLower), byrealSqrtPriceAtTick(tickUpper));
}

function ordered(tickLower: number, tickUpper: number) {
  const lower = Math.min(tickLower, tickUpper);
  const upper = Math.max(tickLower, tickUpper);
  return {
    lower,
    upper,
    sqrtLower: TickUtil.getSqrtPriceAtTick(lower),
    sqrtUpper: TickUtil.getSqrtPriceAtTick(upper),
  };
}

/** Largest liquidity both amounts can fund at `sqrtPriceX64` (Raydium `getLiquidityFromAmounts`). */
export function byrealLiquidityForAmounts(
  sqrtPriceX64: bigint, tickLower: number, tickUpper: number, amount0: bigint, amount1: bigint,
): bigint {
  if (amount0 < 0n || amount1 < 0n) throw new Error("Byreal token amount is negative");
  const { sqrtLower, sqrtUpper } = ordered(tickLower, tickUpper);
  const liquidity = LiquidityMathUtil.getLiquidityFromAmounts(
    new BN(sqrtPriceX64.toString()), sqrtLower, sqrtUpper, new BN(amount0.toString()), new BN(amount1.toString()),
  );
  return BigInt(liquidity.toString());
}

/** Token amounts for `liquidity`. `roundUp` is what a deposit must budget; a withdraw uses round-down. */
export function byrealAmountsForLiquidity(
  liquidity: bigint, sqrtPriceX64: bigint, tickLower: number, tickUpper: number, roundUp: boolean,
): { amount0: bigint; amount1: bigint } {
  if (liquidity < 0n) throw new Error("Byreal liquidity is negative");
  if (liquidity === 0n || tickLower === tickUpper) return { amount0: 0n, amount1: 0n };
  const { sqrtLower, sqrtUpper } = ordered(tickLower, tickUpper);
  const amounts = LiquidityMathUtil.getAmountsForLiquidity(
    new BN(sqrtPriceX64.toString()), sqrtLower, sqrtUpper, new BN(liquidity.toString()), roundUp,
  );
  const amount0 = BigInt(amounts.amountA.toString());
  const amount1 = BigInt(amounts.amountB.toString());
  if (amount0 > U64_MAX || amount1 > U64_MAX) throw new Error("Byreal token amount exceeds u64");
  return { amount0, amount1 };
}

const BPS = 10_000n;

/** Floor square root of a non-negative bigint (Newton's method). */
function sqrtFloor(value: bigint): bigint {
  if (value < 0n) throw new Error("Square root of a negative number");
  if (value < 2n) return value;
  let x = value;
  let y = (x + 1n) >> 1n;
  while (y < x) { x = y; y = (x + value / x) >> 1n; }
  return x;
}

/**
 * The sqrt prices (Q64.64) at the pool price moved down and up by `toleranceBps` of price: floor of
 * sqrt(P × (1 − t)) and ceiling of sqrt(P × (1 + t)), so the band never comes out narrower than asked.
 */
export function byrealSqrtPriceBand(sqrtPriceX64: bigint, toleranceBps: number): { low: bigint; high: bigint } {
  if (sqrtPriceX64 <= 0n) throw new Error("Byreal sqrt price must be positive");
  if (!Number.isInteger(toleranceBps) || toleranceBps < 0 || toleranceBps >= 10_000) throw new Error("Invalid Byreal price tolerance");
  if (toleranceBps === 0) return { low: sqrtPriceX64, high: sqrtPriceX64 };
  const squared = sqrtPriceX64 * sqrtPriceX64;
  const low = sqrtFloor((squared * (BPS - BigInt(toleranceBps))) / BPS);
  const highSquared = (squared * (BPS + BigInt(toleranceBps)) + BPS - 1n) / BPS;
  const highFloor = sqrtFloor(highSquared);
  return { low, high: highFloor * highFloor === highSquared ? highFloor : highFloor + 1n };
}

/**
 * Largest liquidity the two amounts can fund at every pool price within ±`toleranceBps` of `sqrtPriceX64`.
 * A deposit needs the most token0 at the low end of the band and the most token1 at the high end (each amount is
 * monotonic in price), so the two band ends bound every price between them. In a range only a few ticks wide, a price
 * move far smaller than one tick changes the token mix by percent, so an amount-only buffer cannot absorb it
 * (SPCX/SPCXx compound, 2026-12-09/10: PriceSlippageCheck 6021 at 613,730 needed vs 613,722 allowed).
 * `toleranceBps` 0 is exactly `byrealLiquidityForAmounts` at the pool price.
 */
export function byrealLiquidityWithinPriceBand(
  sqrtPriceX64: bigint, tickLower: number, tickUpper: number, amount0: bigint, amount1: bigint, toleranceBps: number,
): bigint {
  if (toleranceBps === 0) return byrealLiquidityForAmounts(sqrtPriceX64, tickLower, tickUpper, amount0, amount1);
  const { low, high } = byrealSqrtPriceBand(sqrtPriceX64, toleranceBps);
  // At each end only the side that end stresses limits the liquidity; the other side is left unbounded.
  const byToken0 = byrealLiquidityForAmounts(low, tickLower, tickUpper, amount0, U64_MAX);
  const byToken1 = byrealLiquidityForAmounts(high, tickLower, tickUpper, U64_MAX, amount1);
  return byToken0 < byToken1 ? byToken0 : byToken1;
}

/**
 * The most of each token `liquidity` can need at any pool price within ±`toleranceBps` (rounded up): token0 at the
 * band's low end, token1 at its high end. `toleranceBps` 0 is `byrealAmountsForLiquidity` at the pool price.
 */
export function byrealAmountsWithinPriceBand(
  liquidity: bigint, sqrtPriceX64: bigint, tickLower: number, tickUpper: number, toleranceBps: number,
): { amount0: bigint; amount1: bigint } {
  const { low, high } = byrealSqrtPriceBand(sqrtPriceX64, toleranceBps);
  return {
    amount0: byrealAmountsForLiquidity(liquidity, low, tickLower, tickUpper, true).amount0,
    amount1: byrealAmountsForLiquidity(liquidity, high, tickLower, tickUpper, true).amount1,
  };
}
