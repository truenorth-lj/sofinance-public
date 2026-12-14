import { readSwapFeeConfig } from "../../fee";
import type { BitgetCredentials } from "../config";
import type { SwapQuoteProvider, SwapQuoteRequest } from "../types";
import { bitgetQuote, BITGET_SOLANA_CHAIN, type BitgetRequestOptions } from "./client";
import { BitgetQuoteError } from "./errors";
import { bitgetExecutionBlockers } from "./execution";
import { bitgetPartnerFeeFields } from "./order";

/**
 * Bitget Wallet adapter. `executable` is true only when no execution blocker stands (fee wallet configured and the
 * router allowlisted). Mints are passed as-is (SOL as the wSOL mint).
 * SoFinance's fee is Bitget's partner `feeRate` on the full input (JSON number `0.001` at 10 bps), paid to the main fee wallet,
 * so the quoted output is net of the same fee Jupiter takes with `platformFeeBps`. Bitget's own platform fee (about
 * 3 bps on same-chain swaps) stays inside `toAmount`. A missing fee wallet fails closed and does not request a quote.
 */
export function createBitgetQuoteProvider(
  credentials: BitgetCredentials | null,
  options: Omit<BitgetRequestOptions, "credentials" | "signal">,
): SwapQuoteProvider {
  return {
    id: "bitget",
    async quote(request: SwapQuoteRequest) {
      if (!credentials) throw new BitgetQuoteError("not_configured", "BGW_API_KEY / BGW_API_SECRET not set");
      const fee = readSwapFeeConfig();
      if (!fee.wallet || fee.bps <= 0 || fee.bps !== request.feeBps) {
        throw new BitgetQuoteError("not_configured", "SOFINANCE_FEE_WALLET is not configured for the Bitget partner fee");
      }
      if (request.amount <= 0n) throw new BitgetQuoteError("invalid_response", "Amount is too small to quote");
      const data = await bitgetQuote({
        fromChain: BITGET_SOLANA_CHAIN, toChain: BITGET_SOLANA_CHAIN,
        fromContract: request.inputMint, toContract: request.outputMint,
        fromAmount: request.amount.toString(), amountUnit: "wei",
        ...bitgetPartnerFeeFields({ bps: fee.bps, wallet: fee.wallet.toBase58() }),
      }, { ...options, credentials, signal: request.signal });
      if (data.estimateRevert === true) throw new BitgetQuoteError("invalid_response", "Bitget estimates this swap would revert");
      return {
        provider: "bitget", inAmount: request.amount, outAmount: data.toAmount,
        executable: bitgetExecutionBlockers().length === 0, priceImpactPct: null, market: data.market,
      };
    },
  };
}
