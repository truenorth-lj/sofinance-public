import type { TransactionInstruction } from "@solana/web3.js";
import type { JupiterRetryBudget } from "../../jupiter/client";
import type { JupiterRouteConstraints } from "../../jupiter-route-retry";
import type { BuildRoute, QuoteRoute } from "../jupiter";

/** Swap providers SoFinance can ask for an ExactIn price and a built route. */
export type SwapQuoteProviderId = "jupiter" | "bitget";

/** `SWAP_QUOTE_SOURCE`: which provider's quote is selected. `best` asks both and keeps the larger output. */
export type SwapQuoteSource = SwapQuoteProviderId | "best";

export const SWAP_QUOTE_SOURCES: readonly SwapQuoteSource[] = ["jupiter", "bitget", "best"];

/**
 * One ExactIn quote, amounts in the smallest unit. `feeBps` is SoFinance's own swap fee on the input
 * (the existing 10 bps). Each adapter accounts for it the way it already is charged, so every provider's
 * `outAmount` is what the user would receive after that fee. Adapters never change the fee.
 *
 * Route-shaping fields are optional. An adapter that cannot honor one ignores it.
 */
export type SwapQuoteRequest = {
  inputMint: string;
  outputMint: string;
  amount: bigint;
  feeBps: number;
  signal?: AbortSignal;
  constraints?: JupiterRouteConstraints;
  budget?: JupiterRetryBudget;
  maxPriceImpactBps?: number;
  wrapAndUnwrapSol?: boolean;
  /** Mint whose fee account receives the protocol fee. The adapter applies it when it charges one. */
  feeMint?: string;
  destinationTokenAccount?: string;
};

export type SwapQuote = {
  provider: SwapQuoteProviderId;
  /** Input the provider was asked to swap (smallest unit). */
  inAmount: bigint;
  /** Expected output after SoFinance's fee and the provider's own fees (smallest unit). */
  outAmount: bigint;
  /** True only when SoFinance can build and sign this provider's route in its own transactions. */
  executable: boolean;
  priceImpactPct?: string | null;
  market?: string | null;
  /**
   * Full route when the adapter has one. Jupiter quotes include it so composed flows keep
   * `otherAmountThreshold` and the route plan. Bitget quotes do not: the order is a separate build.
   */
  route?: QuoteRoute;
};

/**
 * Build the provider's swap route. Wallet accounts are neutral: the homepage knows them
 * from the balance check. An adapter that derives accounts itself ignores them.
 * Simulation of the homepage Buy stays with the caller.
 */
export type SwapBuildRequest = SwapQuoteRequest & {
  wallet: string;
  /** Lowest output the caller will accept. An adapter may raise this to its own slippage floor. */
  minOutAtLeast?: bigint;
  /** Quote this provider already returned, so a comparison does not quote twice. */
  quote?: SwapQuote;
  /** Rebuild instructions for this route instead of quoting again. */
  quotedRoute?: QuoteRoute;
  inputAccount?: string;
  outputAccount?: string;
  feeAccount?: string;
  feeWallet?: string;
  feeAmount?: bigint;
};

/** A built route with that provider's fee already applied. */
export type SwapBuild = {
  provider: SwapQuoteProviderId;
  quote: SwapQuote;
  /** Jupiter: `BuildRoute`. Bitget: `BitgetRoute`, which is a `BuildRoute` plus order metadata. */
  route: BuildRoute;
  minOut: bigint;
  /** `ata`: the fee account must be credited the quoted fee. `partner`: the adapter's fee window. */
  feeCollection: "ata" | "partner";
  /** Price impact the homepage summary reports. The adapter chooses it; the flow does not. */
  reportedPriceImpact: string | null;
  /** After simulation, refuse a new delegate or close authority on the wallet's token accounts. */
  checkTokenControl: boolean;
  /** Thrown when the built instructions have no compute-unit limit. */
  missingLimitMessage: string;
  /** Bitget re-checks the order deadline. Jupiter does nothing. */
  assertSignable: () => void;
  /** Bitget caps `SetComputeUnitPrice`. Jupiter returns the instruction unchanged. */
  capComputeUnitPrice: (instruction: TransactionInstruction, units: number) => TransactionInstruction;
};

/**
 * One swap provider. Callers quote and build through this interface.
 * `quote` is the ExactIn price. `build` is the route (instructions) with that provider's fee applied.
 * Registering another adapter is enough for the selector to quote, build, and fall back;
 * the flows do not name the provider.
 */
export interface SwapProvider {
  readonly id: string;
  /** The provider used when the source is the default, a candidate is not ready, or its build fails. */
  readonly fallback: boolean;
  ready(): { ready: boolean; reason: string };
  /** Reasons this provider must not be asked for an order. Empty when it may. */
  executionBlockers(): readonly string[];
  quote(request: SwapQuoteRequest): Promise<SwapQuote>;
  build(request: SwapBuildRequest): Promise<SwapBuild>;
  /** Whether a quote from this provider may be built. Bitget also requires a market. */
  canBuild(quote: SwapQuote): boolean;
  /** This provider's error reason, or null when the error is not its own. */
  failureReason(error: unknown): string | null;
  /** Extra log fields when this provider's route is the one signed. */
  executedLog(): Record<string, number>;
  /** Extra log fields when this provider was attempted and the fallback was signed instead. */
  failureLog(reason: string): Record<string, string>;
}

/** Same interface. The name is from when providers only quoted. */
export type SwapQuoteProvider = SwapProvider;
