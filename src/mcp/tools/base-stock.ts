import { listBaseStockPools as loadPools, suggestRangeForPool } from "@/lib/base-stock/load";
import type { ListBaseStockPoolsInput, SuggestRangeInput } from "@/mcp/schemas";

export function listBaseStockPools(input: ListBaseStockPoolsInput) {
  return loadPools({ token: input.token, minTvlUsd: input.minTvlUsd });
}

export function suggestRange(input: SuggestRangeInput) {
  if ((input.priceMin === undefined) !== (input.priceMax === undefined) ||
    (input.priceMin !== undefined && input.priceMax !== undefined && !(input.priceMax > input.priceMin))) {
    throw new Error("priceMin and priceMax must both be set, and priceMax must be above priceMin");
  }
  return suggestRangeForPool({
    poolId: input.poolId,
    window: input.window,
    priceMin: input.priceMin,
    priceMax: input.priceMax,
  });
}
