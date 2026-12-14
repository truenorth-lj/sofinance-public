import { getAddress, type Address } from "viem";
import { sqrtPriceAtTick } from "../uniswap-v4/tick-math";
import { BASE_SWAP_FEE_BPS, NATIVE_ETH, WETH } from "./addresses";
import type { BasePool } from "./catalog";
import { depositTargets, swappedInput } from "./liquidity";

/**
 * How much of a deposit is swapped into the other pool token.
 *
 * The live tick (and its sqrt price) decides the side, the same way a deposit is planned.
 * A pool token on the only side the range can hold is not swapped (fee base 0).
 * Inside the range, the swapped share is the amount that leaves the two tokens in the
 * concentrated-liquidity ratio. It is not half unless that ratio is half.
 * ETH is wrapped to WETH first. That wrap is not a swap. After the wrap, WETH follows the pool-token rule.
 * USDC, USDT, ETH or WETH that is not already a token of this pool is swapped in full.
 */
export function swappedLegRaw(input: {
  token: string;
  amountRaw: bigint;
  pool: Pick<BasePool, "token0" | "token1" | "feePips">;
  /** Live pool tick. The catalog observation is only a test default when `sqrtPriceX96` is also omitted. */
  tickCurrent: number;
  sqrtPriceX96?: bigint;
  tickLower: number;
  tickUpper: number;
}): bigint {
  const amount = input.amountRaw;
  if (amount <= 0n) return 0n;
  const token = canonical(input.token);
  const asPoolToken = token === NATIVE_ETH ? WETH : token;
  const side = sideOf(asPoolToken, input.pool);
  if (side === null) return amount;
  const sqrtPriceX96 = input.sqrtPriceX96 ?? sqrtPriceAtTick(input.tickCurrent);
  const targets = depositTargets(sqrtPriceX96, input.tickLower, input.tickUpper);
  return swappedInput({
    side, amount, targets, sqrtPriceX96, feePips: input.pool.feePips, platformFeeBps: BASE_SWAP_FEE_BPS,
  }).swapped;
}

function canonical(token: string): Address {
  return getAddress(token);
}

function sideOf(token: Address, pool: Pick<BasePool, "token0" | "token1">): 0 | 1 | null {
  if (token === pool.token0.address) return 0;
  if (token === pool.token1.address) return 1;
  return null;
}
