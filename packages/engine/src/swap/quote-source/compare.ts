import type { QuoteRoute } from "../jupiter";
import { bitgetExecutionBlockers } from "./bitget/execution";
import { createBitgetQuoteProvider } from "./bitget/provider";
import { readSwapQuoteSourceConfig, type SwapQuoteSourceConfig } from "./config";
import { jupiterQuoteProviderFrom } from "./jupiter";
import { formatSwapQuoteSelection, selectSwapQuote, type SwapQuoteSelection } from "./select";
import type { SwapQuoteRequest } from "./types";

/**
 * Shadow comparison for a Jupiter quote that is already in flight. With `SWAP_QUOTE_SOURCE=jupiter`
 * (default) it does nothing and makes no request. Otherwise it asks Bitget in parallel and logs the
 * selection. The quote shown to the user stays Jupiter's, which is the minimum Buy confirms. A selected,
 * executable Bitget route is built later by `buildAndSimulateSpotSwap` and falls back to Jupiter on any
 * Bitget error. Never rejects, and adds no latency to this quote.
 */
export function compareSwapQuoteInBackground(input: {
  request: Omit<SwapQuoteRequest, "signal">;
  jupiterRoute: Promise<Pick<QuoteRoute, "inAmount" | "outAmount" | "priceImpactPct"> | null>;
  context: string;
  config?: SwapQuoteSourceConfig;
  log?: (line: string) => void;
}): Promise<SwapQuoteSelection | null> {
  const config = input.config ?? readSwapQuoteSourceConfig();
  if (config.source === "jupiter") return Promise.resolve(null);
  // eslint-disable-next-line no-console -- one line of provider ids, amounts and bps; no keys or wallets
  const log = input.log ?? ((line: string) => console.info(line));
  return selectSwapQuote(input.request, {
    source: config.source,
    jupiter: jupiterQuoteProviderFrom(async () => {
      const route = await input.jupiterRoute;
      if (!route) throw new Error("No Jupiter route to compare");
      return route;
    }),
    bitget: createBitgetQuoteProvider(config.bitget, { timeoutMs: config.bitgetTimeoutMs }),
  }).then(selection => {
    log(formatSwapQuoteSelection(selection, input.context, bitgetExecutionBlockers()));
    return selection;
  }, () => null);
}
