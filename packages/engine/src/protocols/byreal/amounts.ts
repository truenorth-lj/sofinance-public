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
