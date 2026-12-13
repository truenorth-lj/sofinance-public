import { getAddress, type Address } from "viem";
import { NATIVE_ETH, WETH } from "./addresses";
import type { BasePool } from "./catalog";

/**
 * How much of a deposit is swapped into the other pool token.
 *
 * A pool token deposited on the only side the range can hold is not swapped (fee base 0).
 * A pool token deposited while the price sits inside the range swaps half.
 * ETH is wrapped to WETH first. That wrap is not a swap. After the wrap, WETH follows the pool-token rule.
 * USDC, USDT, ETH or WETH that is not already a token of this pool is swapped in full.
 */
export function swappedLegRaw(input: {
  token: string;
  amountRaw: bigint;
  pool: Pick<BasePool, "token0" | "token1" | "tickCurrent">;
  tickLower: number;
  tickUpper: number;
}): bigint {
  const amount = input.amountRaw;
  if (amount <= 0n) return 0n;
  const token = canonical(input.token);
  const asPoolToken = token === NATIVE_ETH ? WETH : token;
  const side = sideOf(asPoolToken, input.pool);
  if (side === null) return amount;
  const { tickLower, tickUpper, pool } = input;
  // Price below the range: the position is entirely token0. Price above it: entirely token1.
  const onlyToken0 = pool.tickCurrent < tickLower;
  const onlyToken1 = pool.tickCurrent >= tickUpper;
  if (onlyToken0 && side === 0) return 0n;
  if (onlyToken1 && side === 1) return 0n;
  if (onlyToken0 || onlyToken1) return amount;
  return amount / 2n;
}

function canonical(token: string): Address {
  return getAddress(token);
}

function sideOf(token: Address, pool: Pick<BasePool, "token0" | "token1">): 0 | 1 | null {
  if (token === pool.token0.address) return 0;
  if (token === pool.token1.address) return 1;
  return null;
}
