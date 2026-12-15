import type { TransactionInstruction } from "@solana/web3.js";
import { buildRoute, quoteRoute, type QuoteRoute, type QuoteRouteOptions } from "../jupiter";
import type { SwapBuild, SwapBuildRequest, SwapProvider, SwapQuote, SwapQuoteRequest } from "./types";

/** A Jupiter route as a provider-neutral quote. Jupiter routes are the ones SoFinance builds and signs. */
export function jupiterQuoteFromRoute(route: Pick<QuoteRoute, "inAmount" | "outAmount" | "priceImpactPct">): SwapQuote {
  return {
    provider: "jupiter", inAmount: BigInt(route.inAmount), outAmount: BigInt(route.outAmount), executable: true,
    priceImpactPct: route.priceImpactPct ?? null, market: "jupiter",
  };
}

const unchangedInstruction = (instruction: TransactionInstruction) => instruction;

/**
 * Jupiter adapter over the existing `quoteRoute` / `buildRoute`. SoFinance's fee is charged exactly as today:
 * Jupiter `platformFeeBps` on the full input, so the quoted output is already net of it. `build` returns that
 * route's instructions and does not assemble or simulate a homepage transaction.
 */
export function createJupiterSwapProvider(
  options: Omit<QuoteRouteOptions, "platformFeeBps" | "signal"> = {},
  quote: typeof quoteRoute = quoteRoute,
  build: typeof buildRoute = buildRoute,
): SwapProvider {
  return {
    id: "jupiter",
    async quote(request: SwapQuoteRequest) {
      const route = await quote(request.inputMint, request.outputMint, request.amount, {
        ...options, ...request.jupiter, platformFeeBps: request.feeBps, signal: request.signal,
      });
      return { ...jupiterQuoteFromRoute(route), route };
    },
    async build(request: SwapBuildRequest): Promise<SwapBuild> {
      const route = await build(request.wallet, request.inputMint, request.outputMint, request.amount, {
        ...options, ...request.jupiter, platformFeeBps: request.feeBps, signal: request.signal,
      });
      return {
        provider: "jupiter", quote: { ...jupiterQuoteFromRoute(route), route }, route, minOut: BigInt(route.otherAmountThreshold),
        feeCollection: "ata", assertSignable() {}, capComputeUnitPrice: unchangedInstruction,
      };
    },
  };
}

/** @see createJupiterSwapProvider */
export const createJupiterQuoteProvider = createJupiterSwapProvider;

/**
 * Wraps a Jupiter quote the caller already has in flight, so selection reuses it instead of quoting twice.
 * `build` is unused: the in-flight quote has no wallet, and the caller builds the route itself.
 */
export function jupiterQuoteProviderFrom(route: () => Promise<Pick<QuoteRoute, "inAmount" | "outAmount" | "priceImpactPct">>): SwapProvider {
  return {
    id: "jupiter",
    quote: async () => jupiterQuoteFromRoute(await route()),
    build: async () => { throw new Error("An in-flight Jupiter quote cannot build a route"); },
  };
}
