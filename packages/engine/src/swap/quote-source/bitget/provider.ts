import { computeSwapFee } from "../../fee";
import type { BitgetCredentials } from "../config";
import type { SwapQuoteProvider, SwapQuoteRequest } from "../types";
import { bitgetQuote, BITGET_SOLANA_CHAIN, type BitgetRequestOptions } from "./client";
import { BitgetQuoteError } from "./errors";
import { bitgetExecutionBlockers } from "./execution";

/**
 * Bitget Wallet adapter. `executable` is true only when no execution blocker stands; today fee collection always
 * blocks, so Bitget quotes are compared but never executed. Mints are passed as-is (SOL as the wSOL mint).
 * SoFinance's fee is not passed to Bitget: Bitget is asked to swap the input minus the same
 * `computeSwapFee` amount Jupiter's `platformFeeBps` takes, with Bitget's partner fee at 0, so both outputs
 * are net of the same SoFinance fee. Bitget's own platform fee (about 3 bps on same-chain swaps in our
 * 2026-12-09 retest) stays inside its `toAmount`.
 */
export function createBitgetQuoteProvider(
  credentials: BitgetCredentials | null,
  options: Omit<BitgetRequestOptions, "credentials" | "signal">,
): SwapQuoteProvider {
  return {
    id: "bitget",
    async quote(request: SwapQuoteRequest) {
      if (!credentials) throw new BitgetQuoteError("not_configured", "BGW_API_KEY / BGW_API_SECRET not set");
      const inAmount = request.amount - computeSwapFee(request.amount, request.feeBps);
      if (inAmount <= 0n) throw new BitgetQuoteError("invalid_response", "Amount is too small to quote");
      const data = await bitgetQuote({
        fromChain: BITGET_SOLANA_CHAIN, toChain: BITGET_SOLANA_CHAIN,
        fromContract: request.inputMint, toContract: request.outputMint,
        fromAmount: inAmount.toString(), amountUnit: "wei", feeRate: 0,
      }, { ...options, credentials, signal: request.signal });
      if (data.estimateRevert === true) throw new BitgetQuoteError("invalid_response", "Bitget estimates this swap would revert");
      return { provider: "bitget", inAmount, outAmount: data.toAmount, executable: bitgetExecutionBlockers().length === 0, priceImpactPct: null, market: data.market };
    },
  };
}
