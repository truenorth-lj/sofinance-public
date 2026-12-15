import { createBitgetSwapProvider } from "./bitget/provider";
import { readSwapQuoteSourceConfig, type SwapQuoteSourceConfig } from "./config";
import { createJupiterSwapProvider } from "./jupiter";
import type { SwapProvider } from "./types";

/**
 * The adapters the selector can use. Jupiter is the fallback. Bitget is registered beside it;
 * with the default source the selector never quotes or builds it.
 * Adding a provider means returning another `SwapProvider` from here.
 */
export function swapProviders(config: SwapQuoteSourceConfig = readSwapQuoteSourceConfig()): SwapProvider[] {
  return [
    createJupiterSwapProvider(),
    createBitgetSwapProvider(config.bitget, { timeoutMs: config.bitgetTimeoutMs }),
  ];
}

/** The provider composed flows use. This does not read `SWAP_QUOTE_SOURCE` and does not construct Bitget. */
export function fallbackSwapProvider(): SwapProvider {
  return createJupiterSwapProvider();
}
