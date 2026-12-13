import { amountsForLiquidityFloor } from "../uniswap-v4/position-value";
import { liquidityFromAmount0, liquidityFromAmount1, Q96, sqrtPriceAtTick } from "../uniswap-v4/tick-math";

/**
 * Concentrated-liquidity `L` for a mint or increase.
 * Below the range the position is all token0; above it, all token1; inside, the tighter of the two sides.
 * This is never `amount0 + amount1`.
 */
export function liquidityForAmounts(input: {
  sqrtPriceX96: bigint;
  tickLower: number;
  tickUpper: number;
  amount0: bigint;
  amount1: bigint;
}): bigint {
  if (input.tickLower >= input.tickUpper) throw new Error("The range is empty");
  const lower = sqrtPriceAtTick(input.tickLower);
  const upper = sqrtPriceAtTick(input.tickUpper);
  const price = input.sqrtPriceX96;
  if (price <= 0n) throw new Error("The pool price is missing");
  if (price <= lower) {
    if (input.amount0 <= 0n) return 0n;
    return liquidityFromAmount0(input.amount0, lower, upper);
  }
  if (price >= upper) {
    if (input.amount1 <= 0n) return 0n;
    return liquidityFromAmount1(input.amount1, lower, upper);
  }
  const from0 = input.amount0 > 0n ? liquidityFromAmount0(input.amount0, price, upper) : 0n;
  const from1 = input.amount1 > 0n ? liquidityFromAmount1(input.amount1, lower, price) : 0n;
  if (from0 === 0n) return from1;
  if (from1 === 0n) return from0;
  return from0 < from1 ? from0 : from1;
}

const Q192 = Q96 * Q96;

/**
 * The token0/token1 mix a mint at `sqrtPriceX96` actually consumes.
 * Below the range the position is entirely token0. Above it, entirely token1.
 * Inside, `amount0` and `amount1` are the amounts one reference liquidity would take.
 */
export function depositTargets(sqrtPriceX96: bigint, tickLower: number, tickUpper: number): {
  only: 0 | 1 | null;
  amount0: bigint;
  amount1: bigint;
} {
  if (tickLower >= tickUpper) throw new Error("The range is empty");
  const lower = sqrtPriceAtTick(tickLower);
  const upper = sqrtPriceAtTick(tickUpper);
  if (sqrtPriceX96 <= 0n) throw new Error("The pool price is missing");
  if (sqrtPriceX96 <= lower) return { only: 0, amount0: 1n, amount1: 0n };
  if (sqrtPriceX96 >= upper) return { only: 1, amount0: 0n, amount1: 1n };
  const amounts = amountsForLiquidityFloor(Q96, sqrtPriceX96, lower, upper);
  if (amounts.amount0 <= 0n && amounts.amount1 <= 0n) throw new Error("The range does not take liquidity at this price");
  if (amounts.amount0 <= 0n) return { only: 1, amount0: 0n, amount1: amounts.amount1 };
  if (amounts.amount1 <= 0n) return { only: 0, amount0: amounts.amount0, amount1: 0n };
  return { only: null, amount0: amounts.amount0, amount1: amounts.amount1 };
}

/**
 * How much of a single pool-token deposit is swapped so the remainder matches `targets`.
 * `swapped` is the fee base (before the platform fee). `hopIn` is what the swap spends.
 * `quotedOut` is the other token, after the pool fee and before slippage.
 */
export function swappedInput(input: {
  side: 0 | 1;
  amount: bigint;
  targets: { only: 0 | 1 | null; amount0: bigint; amount1: bigint };
  sqrtPriceX96: bigint;
  feePips: number;
  platformFeeBps: number;
}): { swapped: bigint; stay: bigint; hopIn: bigint; quotedOut: bigint } {
  const { side, amount, targets, sqrtPriceX96, feePips, platformFeeBps } = input;
  if (amount <= 0n) return { swapped: 0n, stay: 0n, hopIn: 0n, quotedOut: 0n };
  if (targets.only === side) return { swapped: 0n, stay: amount, hopIn: 0n, quotedOut: 0n };
  if (targets.only !== null) {
    const fee = (amount * BigInt(platformFeeBps)) / 10_000n;
    const hopIn = amount - fee;
    return { swapped: amount, stay: 0n, hopIn, quotedOut: quoteSpot(hopIn, sqrtPriceX96, side === 0, feePips) };
  }
  const netBps = 10_000n - BigInt(platformFeeBps);
  const poolFee = 1_000_000n - BigInt(feePips);
  const price = sqrtPriceX96;
  const swapped = side === 0
    ? splitSwapped(amount, 10_000n * 1_000_000n * Q192 * targets.amount1, netBps * poolFee * price * price * targets.amount0)
    : splitSwapped(amount, 10_000n * 1_000_000n * price * price * targets.amount0, netBps * poolFee * Q192 * targets.amount1);
  const fee = (swapped * BigInt(platformFeeBps)) / 10_000n;
  const hopIn = swapped - fee;
  const stay = amount - swapped;
  return {
    swapped, stay, hopIn,
    quotedOut: hopIn > 0n ? quoteSpot(hopIn, sqrtPriceX96, side === 0, feePips) : 0n,
  };
}

/** Spot output of `amountIn` through this pool, after the pool fee, before slippage. */
export function quoteSpot(amountIn: bigint, sqrtPriceX96: bigint, zeroForOne: boolean, feePips: number): bigint {
  if (amountIn <= 0n || sqrtPriceX96 <= 0n) throw new Error("A swap quote is required");
  const net = amountIn - (amountIn * BigInt(feePips)) / 1_000_000n;
  if (net <= 0n) throw new Error("The amount is too small to swap");
  const out = zeroForOne
    ? (net * sqrtPriceX96 * sqrtPriceX96) / Q192
    : (net * Q192) / (sqrtPriceX96 * sqrtPriceX96);
  if (out <= 0n) throw new Error("The swap quotes no output");
  return out;
}

/**
 * Slippage floor for a mint or increase minimum. Zero stays zero. A floor that rounds to zero stays zero:
 * a 1-wei fee must not block the compound.
 */
export function slippageFloor(amount: bigint, slippageBps: number): bigint {
  if (amount <= 0n) return 0n;
  if (!Number.isInteger(slippageBps) || slippageBps < 0 || slippageBps >= 10_000) {
    throw new Error("Slippage must be a whole number of basis points under 100%");
  }
  return (amount * BigInt(10_000 - slippageBps)) / 10_000n;
}

function splitSwapped(amount: bigint, denom: bigint, numer: bigint): bigint {
  if (denom <= 0n) return amount;
  if (numer <= 0n) return 0n;
  const swapped = (amount * denom) / (denom + numer);
  if (swapped <= 0n) return 0n;
  return swapped > amount ? amount : swapped;
}

/** Floor a positive amount by `slippageBps`. A zero amount stays zero (that side is not deposited). */
export function minimumOut(amount: bigint, slippageBps: number): bigint {
  if (amount <= 0n) return 0n;
  if (!Number.isInteger(slippageBps) || slippageBps < 0 || slippageBps >= 10_000) {
    throw new Error("Slippage must be a whole number of basis points under 100%");
  }
  const min = (amount * BigInt(10_000 - slippageBps)) / 10_000n;
  if (min <= 0n) throw new Error("Slippage leaves no minimum out");
  return min;
}
