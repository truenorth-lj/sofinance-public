import { quoteRoute, type QuoteRoute, type QuoteRouteOptions } from "../jupiter";
import type { SwapQuote, SwapQuoteProvider, SwapQuoteRequest } from "./types";

/** A Jupiter route as a provider-neutral quote. Jupiter routes are the ones SoFinance builds and signs. */
export function jupiterQuoteFromRoute(route: Pick<QuoteRoute, "inAmount" | "outAmount" | "priceImpactPct">): SwapQuote {
  return {
    provider: "jupiter", inAmount: BigInt(route.inAmount), outAmount: BigInt(route.outAmount), executable: true,
    priceImpactPct: route.priceImpactPct ?? null, market: "jupiter",
  };
}

/**
 * Jupiter adapter over the existing `quoteRoute`. SoFinance's fee is charged exactly as today: Jupiter
 * `platformFeeBps` on the full input, so the quoted output is already net of it.
 */
export function createJupiterQuoteProvider(
  options: Omit<QuoteRouteOptions, "platformFeeBps" | "signal"> = {},
  quote: typeof quoteRoute = quoteRoute,
): SwapQuoteProvider {
  return {
    id: "jupiter",
    async quote(request: SwapQuoteRequest) {
      const route = await quote(request.inputMint, request.outputMint, request.amount, {
        ...options, platformFeeBps: request.feeBps, signal: request.signal,
      });
      return jupiterQuoteFromRoute(route);
    },
  };
}

/** Wraps a Jupiter quote the caller already has in flight, so selection reuses it instead of quoting twice. */
export function jupiterQuoteProviderFrom(route: () => Promise<Pick<QuoteRoute, "inAmount" | "outAmount" | "priceImpactPct">>): SwapQuoteProvider {
  return { id: "jupiter", quote: async () => jupiterQuoteFromRoute(await route()) };
}
