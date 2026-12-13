import { createBaseClmmAdapter } from "@/lib/base-clmm/adapter";
import { uniswapV4BaseDescriptor } from "./descriptor";
import { listHoldings, readHolding } from "./holdings.server";

export function createUniswapV4BaseAdapter() {
  return createBaseClmmAdapter(uniswapV4BaseDescriptor, { listHoldings, readHolding });
}
