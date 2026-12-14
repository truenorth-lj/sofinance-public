import { baseClmmModule } from "@/lib/base-clmm/module";
import { uniswapV4BaseDescriptor } from "./descriptor";

export const uniswapV4BaseModule = baseClmmModule(uniswapV4BaseDescriptor, async () => (await import("./adapter.server")).createUniswapV4BaseAdapter());
