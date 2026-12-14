import { aerodromeSlipstreamDescriptor } from "./aerodrome-slipstream/descriptor";
import { byrealClmmDescriptor } from "./byreal-clmm/descriptor";
import { meteoraDlmmDescriptor } from "./meteora-dlmm/descriptor";
import { orcaWhirlpoolDescriptor } from "./orca-whirlpool/descriptor";
import { raydiumClmmDescriptor } from "./raydium-clmm/descriptor";
import { uniswapV3BaseDescriptor } from "./uniswap-v3-base/descriptor";
import { uniswapV4BaseDescriptor } from "./uniswap-v4-base/descriptor";
import { uniswapV4RhcDescriptor } from "./uniswap-v4-rhc/descriptor";
import type { DexDescriptor } from "./types";

/**
 * Client-safe list of registered DEX descriptors; must name the same DEXes as `modules.ts` (registry.test.ts checks).
 * Each DEX adds its `src/lib/dex/<id>/descriptor.ts` here.
 */
export const DEX_DESCRIPTORS: readonly DexDescriptor[] = Object.freeze([meteoraDlmmDescriptor, orcaWhirlpoolDescriptor, uniswapV4RhcDescriptor, raydiumClmmDescriptor, byrealClmmDescriptor, aerodromeSlipstreamDescriptor, uniswapV3BaseDescriptor, uniswapV4BaseDescriptor]);
