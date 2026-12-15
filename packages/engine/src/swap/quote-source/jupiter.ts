import type { TransactionInstruction } from "@solana/web3.js";
import { buildRoute, quoteRoute, type BuildRouteOptions, type QuoteRoute, type QuoteRouteOptions } from "../jupiter";
import type { SwapBuild, SwapBuildRequest, SwapProvider, SwapQuote, SwapQuoteRequest } from "./types";

/** A Jupiter route as a provider-neutral quote. Jupiter routes are the ones SoFinance builds and signs. */
export function jupiterQuoteFromRoute(route: Pick<QuoteRoute, "inAmount" | "outAmount" | "priceImpactPct">): SwapQuote {
  return {
    provider: "jupiter", inAmount: BigInt(route.inAmount), outAmount: BigInt(route.outAmount), executable: true,
    priceImpactPct: route.priceImpactPct ?? null, market: "jupiter",
  };
}

const unchangedInstruction = (instruction: TransactionInstruction) => instruction;
const noFailure = () => null;
const noNumbers = () => ({});
const noFields = () => ({});

/**
 * Copy only the route-shaping keys the caller set, then apply the fee and the signal.
 * A missing key keeps the adapter's default (the compare script's account budget). An explicit
 * `undefined` is kept, because composed quotes assert that shape.
 */
function withRouteOptions<T extends QuoteRouteOptions | BuildRouteOptions>(
  defaults: T, request: SwapQuoteRequest, fields: (keyof SwapQuoteRequest)[],
): T {
  const set: Partial<SwapQuoteRequest> = {};
  for (const field of fields) if (field in request) set[field] = request[field] as never;
  return { ...defaults, ...set, platformFeeBps: request.feeBps, signal: request.signal };
}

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
    fallback: true,
    ready: () => ({ ready: true, reason: "" }),
    executionBlockers: () => [],
    failureReason: noFailure,
    executedLog: noNumbers,
    failureLog: noFields,
    canBuild: (swapQuote) => swapQuote.executable && swapQuote.provider === "jupiter",
    async quote(request: SwapQuoteRequest) {
      const route = await quote(request.inputMint, request.outputMint, request.amount, withRouteOptions(options, request, [
        "constraints", "budget", "maxPriceImpactBps",
      ]));
      return { ...jupiterQuoteFromRoute(route), route };
    },
    async build(request: SwapBuildRequest): Promise<SwapBuild> {
      const route = await build(request.wallet, request.inputMint, request.outputMint, request.amount, {
        ...withRouteOptions(options, request, [
          "constraints", "budget", "maxPriceImpactBps", "wrapAndUnwrapSol", "feeMint", "destinationTokenAccount",
        ]),
        ...(request.quotedRoute ? { quoted: request.quotedRoute } : {}),
      });
      return {
        provider: "jupiter", quote: { ...jupiterQuoteFromRoute(route), route }, route, minOut: BigInt(route.otherAmountThreshold),
        feeCollection: "ata", reportedPriceImpact: route.priceImpactPct ?? null, checkTokenControl: false,
        missingLimitMessage: "Spot swap is missing its compute-unit limit",
        assertSignable() {}, capComputeUnitPrice: unchangedInstruction,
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
    fallback: false,
    ready: () => ({ ready: true, reason: "" }),
    executionBlockers: () => [],
    failureReason: noFailure,
    executedLog: noNumbers,
    failureLog: noFields,
    canBuild: () => false,
    quote: async () => jupiterQuoteFromRoute(await route()),
    build: async () => { throw new Error("An in-flight Jupiter quote cannot build a route"); },
  };
}
