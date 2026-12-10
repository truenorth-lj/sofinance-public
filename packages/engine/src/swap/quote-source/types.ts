/** Swap quote providers SoFinance can ask for an ExactIn price. */
export type SwapQuoteProviderId = "jupiter" | "bitget";

/** `SWAP_QUOTE_SOURCE`: which provider's quote is selected. `best` asks both and keeps the larger output. */
export type SwapQuoteSource = SwapQuoteProviderId | "best";

export const SWAP_QUOTE_SOURCES: readonly SwapQuoteSource[] = ["jupiter", "bitget", "best"];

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
};

export interface SwapQuoteProvider {
  readonly id: SwapQuoteProviderId;
  quote(request: SwapQuoteRequest): Promise<SwapQuote>;
}
