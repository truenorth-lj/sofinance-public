import { positionSide } from "../../quote-math";
import { orcaTickIndexToSqrtPrice } from "./position";

/**
 * Whirlpool liquidity sizing (pure bigint, Q64.64), the inverse of `orcaAmountsForLiquidity`:
 * - `orcaLiquidityForAmounts`: the most liquidity both amounts can pay for (rounded down), as `increase_liquidity`
 *   would draw it at the current price.
 * - `orcaAmountsForLiquidityRoundUp`: what `increase_liquidity` charges for `liquidity` (the program rounds up), used
 *   to check the token maximums before building.
 */
const U64_MAX = (1n << 64n) - 1n;

function liquidityFromA(amount: bigint, from: bigint, to: bigint): bigint {
  // L = amount * from * to / ((to - from) << 64)
  if (to <= from) return 0n;
  return (amount * from * to) / ((to - from) << 64n);
}

function liquidityFromB(amount: bigint, from: bigint, to: bigint): bigint {
  // L = (amount << 64) / (to - from)
  if (to <= from) return 0n;
  return (amount << 64n) / (to - from);
}

const ceilDiv = (a: bigint, b: bigint) => (a + b - 1n) / b;

export function orcaLiquidityForAmounts(sqrtPriceX64: bigint, tickLower: number, tickUpper: number, amountA: bigint, amountB: bigint): bigint {
  if (tickLower >= tickUpper) throw new Error("Orca range must have the lower tick below the upper tick");
  if (amountA < 0n || amountB < 0n) throw new Error("Orca amounts must be non-negative");
  const lower = orcaTickIndexToSqrtPrice(tickLower);
  const upper = orcaTickIndexToSqrtPrice(tickUpper);
  const side = positionSide(sqrtPriceX64, lower, upper);
  if (side === "below") return liquidityFromA(amountA, lower, upper);
  if (side === "above") return liquidityFromB(amountB, lower, upper);
  const fromA = liquidityFromA(amountA, sqrtPriceX64, upper);
  const fromB = liquidityFromB(amountB, lower, sqrtPriceX64);
  return fromA < fromB ? fromA : fromB;
}

export function orcaAmountsForLiquidityRoundUp(liquidity: bigint, sqrtPriceX64: bigint, tickLower: number, tickUpper: number): { amountA: bigint; amountB: bigint } {
  if (liquidity < 0n) throw new Error("Invalid Orca liquidity");
  if (liquidity === 0n) return { amountA: 0n, amountB: 0n };
  const lower = orcaTickIndexToSqrtPrice(tickLower);
  const upper = orcaTickIndexToSqrtPrice(tickUpper);
  const tokenA = (from: bigint, to: bigint) => ceilDiv(ceilDiv((liquidity * (to - from)) << 64n, to), from);
  const tokenB = (from: bigint, to: bigint) => ceilDiv(liquidity * (to - from), 1n << 64n);
  const side = positionSide(sqrtPriceX64, lower, upper);
  const amounts = side === "below" ? { amountA: tokenA(lower, upper), amountB: 0n }
    : side === "above" ? { amountA: 0n, amountB: tokenB(lower, upper) }
      : { amountA: tokenA(sqrtPriceX64, upper), amountB: tokenB(lower, sqrtPriceX64) };
  if (amounts.amountA > U64_MAX || amounts.amountB > U64_MAX) throw new Error("Orca token amount exceeds u64 range");
  return amounts;
}
