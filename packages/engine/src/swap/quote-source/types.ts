import type { TransactionInstruction } from "@solana/web3.js";
import type { BuildRoute, BuildRouteOptions, QuoteRoute, QuoteRouteOptions } from "../jupiter";

/** Swap providers SoFinance can ask for an ExactIn price and a built route. */
export type SwapQuoteProviderId = "jupiter" | "bitget";

/** `SWAP_QUOTE_SOURCE`: which provider's quote is selected. `best` asks both and keeps the larger output. */
export type SwapQuoteSource = SwapQuoteProviderId | "best";

export const SWAP_QUOTE_SOURCES: readonly SwapQuoteSource[] = ["jupiter", "bitget", "best"];

/** Jupiter route options other than the fee and the abort signal. The adapter applies `feeBps` itself. Bitget ignores this. */
export type JupiterSwapOptions = Omit<BuildRouteOptions & QuoteRouteOptions, "platformFeeBps" | "signal">;

/**
 * One ExactIn quote, amounts in the smallest unit. `feeBps` is SoFinance's own swap fee on the input
 * (the existing 10 bps). Each adapter accounts for it the way it already is charged, so every provider's
 * `outAmount` is what the user would receive after that fee. Adapters never change the fee.
 */
export type SwapQuoteRequest = {
  inputMint: string;
  outputMint: string;
  amount: bigint;
  feeBps: number;
  signal?: AbortSignal;
  /** Per-call Jupiter quote options. Bitget ignores them. */
  jupiter?: JupiterSwapOptions;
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

/** Wallet accounts and the on-chain minimum for a Bitget order. Jupiter ignores this. */
export type BitgetSwapOrderOptions = {
  market: string;
  inputAccount: string;
  outputAccount: string;
  feeAccount: string;
  feeWallet: string;
  feeAmount: bigint;
  /** Lowest output the order may put on chain (confirmed minimum, or the quote minus slippage). */
  minOutAtLeast: bigint;
  /** Reuse a quote already taken, so `best` does not quote Bitget twice. */
  quote?: SwapQuote;
};

/** Build the provider's swap route. Simulation of the homepage Buy stays with the caller. */
export type SwapBuildRequest = {
  wallet: string;
  inputMint: string;
  outputMint: string;
  amount: bigint;
  feeBps: number;
  signal?: AbortSignal;
  jupiter?: JupiterSwapOptions;
  bitget?: BitgetSwapOrderOptions;
};

/** A built route with that provider's fee already applied. */
export type SwapBuild = {
  provider: SwapQuoteProviderId;
  quote: SwapQuote;
  /** Jupiter: `BuildRoute`. Bitget: `BitgetRoute`, which is a `BuildRoute` plus order metadata. */
  route: BuildRoute;
  minOut: bigint;
  /** `ata`: Jupiter credits the fee account exactly. `partner`: Bitget's fee window. */
  feeCollection: "ata" | "partner";
  /** Bitget re-checks the order deadline. Jupiter does nothing. */
  assertSignable: () => void;
  /** Bitget caps `SetComputeUnitPrice`. Jupiter returns the instruction unchanged. */
  capComputeUnitPrice: (instruction: TransactionInstruction, units: number) => TransactionInstruction;
};

/**
 * One swap provider. Callers quote and build through this interface.
 * `quote` is the ExactIn price. `build` is the route (instructions) with that provider's fee applied.
 */
export interface SwapProvider {
  readonly id: SwapQuoteProviderId;
  quote(request: SwapQuoteRequest): Promise<SwapQuote>;
  build(request: SwapBuildRequest): Promise<SwapBuild>;
}

/** Same interface. The name is from when providers only quoted. */
export type SwapQuoteProvider = SwapProvider;
