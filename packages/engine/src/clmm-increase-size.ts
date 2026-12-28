import { padAmountMax, positionSide, toleranceLiquidity } from "./quote-math";

/**
 * Shared CLMM increase-liquidity sizing for Byreal, Orca and Raydium.
 *
 * A flat slippage pad on `amountMax` is enough in the middle of a range, where a
 * few tens of bps of price drift change token amounts by a similar fraction.
 * Near `tickLower` / `tickUpper` the scarce token's required amount is a small
 * residual, so the same drift (including the swap legs in the same transaction)
 * can jump that residual by tens of percent and trip PriceSlippageCheck.
 *
 * Centered deposits keep the previous shrink-and-pad so narrow same-stock
 * presets still deploy nearly all swapped capital. Near a range edge, liquidity
 * is reduced against a realistic in-flight / post-swap drift (`PRICE_DRIFT_BPS`),
 * not against `toleranceBps`. Caps still use `toleranceBps`, cover the worst
 * required amount inside the drift band, and never exceed what the swap legs
 * guarantee.
 */

export type ClmmAmountMath = {
  sqrtPriceAtTick: (tick: number) => bigint;
  liquidityForAmounts: (sqrtPriceX64: bigint, amount0: bigint, amount1: bigint) => bigint;
  amountsForLiquidity: (liquidity: bigint, sqrtPriceX64: bigint) => { amount0: bigint; amount1: bigint };
};

export type ClmmIncreaseSize = {
  liquidity: bigint;
  amount0Max: bigint;
  amount1Max: bigint;
  required0: bigint;
  required1: bigint;
};

export type TargetPoolHop = {
  routePlan: readonly {
    bps: number;
    swapInfo: { ammKey: string; inputMint: string; outputMint: string; inAmount: string };
  }[];
};

const BPS = 10_000n;
const SQRT_SCALE = 100_000_000n;
/**
 * Realistic pool-price drift between quote and landing, including a small
 * post-swap move. Target-pool hop impact is projected separately before sizing.
 * This is independent of `toleranceBps`, which only pads `amountMax`.
 */
export const PRICE_DRIFT_BPS = 2;

/** Integer square root, floor. */
export function bigintSqrt(value: bigint): bigint {
  if (value < 0n) throw new Error("sqrt of negative");
  if (value < 2n) return value;
  let x0 = value;
  let x1 = (x0 + 1n) >> 1n;
  while (x1 < x0) {
    x0 = x1;
    x1 = (x0 + value / x0) >> 1n;
  }
  return x0;
}

/** Move a Q64.64 sqrt price by a token1/token0 price change of `numer/denom`. */
export function scaleSqrtPrice(sqrtPriceX64: bigint, numer: bigint, denom: bigint): bigint {
  if (sqrtPriceX64 <= 0n || numer <= 0n || denom <= 0n) throw new Error("Invalid sqrt price scale");
  return sqrtPriceX64 * bigintSqrt(numer * SQRT_SCALE * SQRT_SCALE / denom) / SQRT_SCALE;
}

/** Sqrt-price band for a token-price tolerance of `toleranceBps`. */
export function sqrtPriceToleranceBand(sqrtPriceX64: bigint, toleranceBps: number): { low: bigint; high: bigint } {
  if (!Number.isInteger(toleranceBps) || toleranceBps < 0 || toleranceBps >= 10_000) throw new Error("Invalid price tolerance");
  if (toleranceBps === 0) return { low: sqrtPriceX64, high: sqrtPriceX64 };
  return {
    low: scaleSqrtPrice(sqrtPriceX64, BPS - BigInt(toleranceBps), BPS),
    high: scaleSqrtPrice(sqrtPriceX64, BPS + BigInt(toleranceBps), BPS),
  };
}

const ceilDiv = (a: bigint, b: bigint) => (a + b - 1n) / b;

/**
 * Next Q64.64 sqrt price after swapping `amountIn` of one pool token in,
 * constant-liquidity. `zeroForOne` is token0 → token1 (price falls).
 */
export function nextSqrtPriceFromInput(sqrtPriceX64: bigint, liquidity: bigint, amountIn: bigint, zeroForOne: boolean): bigint {
  if (sqrtPriceX64 <= 0n || liquidity <= 0n || amountIn < 0n) throw new Error("Invalid next sqrt price input");
  if (amountIn === 0n) return sqrtPriceX64;
  if (zeroForOne) {
    const numerator = liquidity << 64n;
    const product = amountIn * sqrtPriceX64;
    return ceilDiv(numerator * sqrtPriceX64, numerator + product);
  }
  return sqrtPriceX64 + (amountIn << 64n) / liquidity;
}

/**
 * Pool sqrt price after Jupiter hops that go through `poolId`. A missing,
 * split or repeated target-pool hop leaves the price unchanged: the tolerance
 * band still covers ordinary drift.
 */
export function projectClmmSqrtAfterRoutes(input: {
  poolId: string;
  mint0: string;
  mint1: string;
  sqrtPriceX64: bigint;
  poolLiquidity: bigint;
  routes: readonly TargetPoolHop[];
}): bigint {
  let price = input.sqrtPriceX64;
  let hops = 0;
  for (const route of input.routes) for (const leg of route.routePlan) {
    if (leg.swapInfo.ammKey !== input.poolId) continue;
    hops++;
    if (hops > 1 || leg.bps !== 10_000) return input.sqrtPriceX64;
    const zeroForOne = leg.swapInfo.inputMint === input.mint0 && leg.swapInfo.outputMint === input.mint1;
    const oneForZero = leg.swapInfo.inputMint === input.mint1 && leg.swapInfo.outputMint === input.mint0;
    if (!zeroForOne && !oneForZero) return input.sqrtPriceX64;
    const amountIn = BigInt(leg.swapInfo.inAmount);
    if (amountIn <= 0n || input.poolLiquidity <= 0n) return input.sqrtPriceX64;
    price = nextSqrtPriceFromInput(price, input.poolLiquidity, amountIn, zeroForOne);
  }
  return price;
}

function maxRequired(
  math: ClmmAmountMath, liquidity: bigint, prices: readonly bigint[],
): { amount0: bigint; amount1: bigint } {
  let amount0 = 0n;
  let amount1 = 0n;
  for (const price of prices) {
    const next = math.amountsForLiquidity(liquidity, price);
    if (next.amount0 > amount0) amount0 = next.amount0;
    if (next.amount1 > amount1) amount1 = next.amount1;
  }
  return { amount0, amount1 };
}

function evaluationPrices(
  sqrtPriceX64: bigint, sqrtLower: bigint, sqrtUpper: bigint, driftBps: number,
): { prices: bigint[]; nearEdge: boolean } {
  const side = positionSide(sqrtPriceX64, sqrtLower, sqrtUpper);
  if (side !== "inside") return { prices: [sqrtPriceX64], nearEdge: false };
  const band = sqrtPriceToleranceBand(sqrtPriceX64, driftBps);
  // A bound one tick past the drift band still makes the residual token jump.
  // Centered Tight is ±5 bp, so a 3 bp proximity check does not treat it as
  // one-sided. Never use the wider amountMax tolerance for this test.
  const reach = sqrtPriceToleranceBand(sqrtPriceX64, driftBps + 1);
  const nearEdge = reach.low <= sqrtLower || reach.high >= sqrtUpper;
  const low = band.low > sqrtLower ? band.low : sqrtLower + 1n;
  const high = band.high < sqrtUpper ? band.high : sqrtUpper - 1n;
  const prices = [sqrtPriceX64];
  if (low !== sqrtPriceX64 && low > sqrtLower && low < sqrtUpper) prices.push(low);
  if (high !== sqrtPriceX64 && high > sqrtLower && high < sqrtUpper) prices.push(high);
  return { prices, nearEdge };
}

function capAmount(need: bigint, available: bigint, toleranceBps: number, worst: bigint): bigint {
  if (available <= 0n || (need === 0n && worst === 0n)) return 0n;
  const padded = need === 0n || need > available ? 0n : padAmountMax(need, available, toleranceBps);
  const covered = worst > padded ? worst : padded;
  return covered < available ? covered : available;
}

/**
 * Size increase-liquidity from the post-swap available amounts. When the
 * previous shrink-and-pad already covers the realistic drift band, keep it.
 * Near a range edge the liquidity is reduced so both tokens still fit after
 * that drift, without sizing a centered narrow range as if it were one-sided.
 */
export function sizeClmmIncrease(input: {
  math: ClmmAmountMath;
  sqrtPriceX64: bigint;
  tickLower: number;
  tickUpper: number;
  sqrtLower?: bigint;
  sqrtUpper?: bigint;
  available0: bigint;
  available1: bigint;
  toleranceBps: number;
}): ClmmIncreaseSize {
  const { math, sqrtPriceX64, tickLower, tickUpper, available0, available1, toleranceBps } = input;
  if (available0 < 0n || available1 < 0n) throw new Error("Available token amount is negative");
  const sqrtLower = input.sqrtLower ?? math.sqrtPriceAtTick(tickLower);
  const sqrtUpper = input.sqrtUpper ?? math.sqrtPriceAtTick(tickUpper);
  const { prices, nearEdge } = evaluationPrices(sqrtPriceX64, sqrtLower, sqrtUpper, PRICE_DRIFT_BPS);
  const full = math.liquidityForAmounts(sqrtPriceX64, available0, available1);
  const currentStyle = toleranceLiquidity(full, toleranceBps);
  const currentRequired = currentStyle > 0n
    ? math.amountsForLiquidity(currentStyle, sqrtPriceX64)
    : { amount0: 0n, amount1: 0n };
  const currentWorst = currentStyle > 0n ? maxRequired(math, currentStyle, prices) : { amount0: 0n, amount1: 0n };
  // Centered narrow presets keep the previous shrink-and-pad: a 2 bp mix shift
  // on a ±5 bp range is normal and must not be treated as a one-sided deposit.
  // Near a bound the same drift jumps the residual token, so shrink only then.
  const currentFits = currentStyle > 0n
    && currentRequired.amount0 <= available0
    && currentRequired.amount1 <= available1
    && (!nearEdge || (currentWorst.amount0 <= available0 && currentWorst.amount1 <= available1));

  let liquidity = currentStyle;
  if (!currentFits) {
    liquidity = prices.reduce((min, price) => {
      const next = math.liquidityForAmounts(price, available0, available1);
      return next < min ? next : min;
    }, full);
    liquidity = toleranceLiquidity(liquidity, toleranceBps);
    // Rounding can still leave a 1-unit overflow at a band edge; walk down.
    for (let step = 0; step < 8 && liquidity > 0n; step++) {
      const worst = maxRequired(math, liquidity, prices);
      if (worst.amount0 <= available0 && worst.amount1 <= available1) break;
      liquidity -= 1n;
    }
  }
  if (liquidity <= 0n) {
    return { liquidity: 0n, amount0Max: 0n, amount1Max: 0n, required0: 0n, required1: 0n };
  }
  const required = math.amountsForLiquidity(liquidity, sqrtPriceX64);
  const worst = nearEdge || prices.length > 1 ? maxRequired(math, liquidity, prices) : required;
  return {
    liquidity,
    required0: required.amount0,
    required1: required.amount1,
    amount0Max: capAmount(required.amount0, available0, toleranceBps, worst.amount0),
    amount1Max: capAmount(required.amount1, available1, toleranceBps, worst.amount1),
  };
}
