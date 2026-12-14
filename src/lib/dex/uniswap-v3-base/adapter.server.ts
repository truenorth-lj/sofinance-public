import { createBaseClmmAdapter } from "@/lib/base-clmm/adapter";
import { uniswapV3BaseDescriptor } from "./descriptor";
import { listHoldings, readHolding } from "./holdings.server";

export function createUniswapV3BaseAdapter() {
  return createBaseClmmAdapter(uniswapV3BaseDescriptor, { listHoldings, readHolding });
}
