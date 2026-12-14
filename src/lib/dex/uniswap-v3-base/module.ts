import { baseClmmModule } from "@/lib/base-clmm/module";
import { uniswapV3BaseDescriptor } from "./descriptor";

export const uniswapV3BaseModule = baseClmmModule(uniswapV3BaseDescriptor, async () => (await import("./adapter.server")).createUniswapV3BaseAdapter());
