import { buildAddLiquidityTx as buildUnsigned } from "@/lib/base-stock/add-liquidity";
import { assertStockLpAllowed } from "@/lib/base-stock/geoblock";
import { listBaseStockPools as loadPools, suggestRangeForPool } from "@/lib/base-stock/load";
import { mcpRequestCountry } from "@/mcp/request-country";
import type { BuildAddLiquidityTxInput, ListBaseStockPoolsInput, SuggestRangeInput } from "@/mcp/schemas";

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

export function buildAddLiquidityTx(input: BuildAddLiquidityTxInput, context?: { country?: string | null }) {
  assertStockLpAllowed(context?.country ?? mcpRequestCountry.getStore());
  return buildUnsigned(input);
}
