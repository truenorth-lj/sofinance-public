import { liquidityFromAmount0, liquidityFromAmount1, sqrtPriceAtTick } from "../uniswap-v4/tick-math";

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
