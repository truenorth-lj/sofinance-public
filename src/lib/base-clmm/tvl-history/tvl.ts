/**
 * USD TVL of one Base pool at one block: principal reserves (initialized-tick sweep) priced by a Chainlink feed.
 *
 * The anchor token (WETH, cbBTC or USDC) is priced by its Chainlink USD feed at the same block. The pool's other
 * token is priced through the pool's own price against the anchor, the same way a pool UI values a pair. Uncollected
 * fees are not in the principal, so this is the reserve-side TVL, not a vault balance.
 */
import type { PublicClient } from "viem";
import type { BasePool, BaseToken } from "@sofinance/engine/protocols/base-cl";
import { readFeedUsd, readTickSet, type PriceAnchor } from "./chain";
import { reservesFromTicks } from "./reserves";

/** Tag on every backfilled day. Bump the suffix when the method changes. */
export const BACKFILL_SOURCE = "backfill:rpc-archive-v1";

const ANCHOR_BY_SYMBOL: Readonly<Record<string, PriceAnchor>> = { WETH: "ETH", cbBTC: "BTC", USDC: "USD" };

export type PoolAnchor = { side: 0 | 1; anchor: PriceAnchor };

/** The token of the pool a Chainlink feed prices directly. Throws for a pool that has none (never silently guesses). */
export function poolAnchor(pool: Pick<BasePool, "token0" | "token1">): PoolAnchor {
  const sides: [0 | 1, BaseToken][] = [[1, pool.token1], [0, pool.token0]];
  for (const [side, token] of sides) {
    const anchor = ANCHOR_BY_SYMBOL[token.symbol];
    if (anchor) return { side, anchor };
  }
  throw new Error(`No Chainlink-priced token in ${pool.token0.symbol}/${pool.token1.symbol}`);
}

export type TvlReading = {
  tvlUsd: number; blockNumber: bigint; amount0: number; amount1: number; anchor: PriceAnchor; anchorUsd: number; tick: number;
};

/** Pure: reserves and prices to USD. `token1PerToken0` is the pool price in raw-decimal-adjusted units. */
export function tvlFromReserves(input: {
  pool: Pick<BasePool, "token0" | "token1">; amount0Raw: bigint; amount1Raw: bigint; sqrtPriceX96: bigint; anchorUsd: number;
}): { tvlUsd: number; amount0: number; amount1: number } {
  const { pool } = input;
  const amount0 = Number(input.amount0Raw) / 10 ** pool.token0.decimals;
  const amount1 = Number(input.amount1Raw) / 10 ** pool.token1.decimals;
  const root = Number(input.sqrtPriceX96) / 2 ** 96;
  const token1PerToken0 = root * root * 10 ** (pool.token0.decimals - pool.token1.decimals);
  if (!(token1PerToken0 > 0) || !Number.isFinite(token1PerToken0)) throw new Error("Pool price is not positive");
  const { side } = poolAnchor(pool);
  const tvlUsd = side === 1
    ? (amount1 + amount0 * token1PerToken0) * input.anchorUsd
    : (amount0 + amount1 / token1PerToken0) * input.anchorUsd;
  if (!Number.isFinite(tvlUsd) || tvlUsd <= 0) throw new Error("TVL is not a positive number");
  return { tvlUsd, amount0, amount1 };
}

export async function readPoolTvlAt(client: PublicClient, pool: BasePool, blockNumber: bigint): Promise<TvlReading> {
  const { anchor } = poolAnchor(pool);
  const [set, anchorUsd] = await Promise.all([readTickSet(client, pool, blockNumber), readFeedUsd(client, anchor, blockNumber)]);
  const reserves = reservesFromTicks({ sqrtPriceX96: set.sqrtPriceX96, currentTick: set.tick, ticks: set.ticks });
  const value = tvlFromReserves({ pool, amount0Raw: reserves.amount0, amount1Raw: reserves.amount1, sqrtPriceX96: set.sqrtPriceX96, anchorUsd });
  return { ...value, blockNumber, anchor, anchorUsd, tick: set.tick };
}
