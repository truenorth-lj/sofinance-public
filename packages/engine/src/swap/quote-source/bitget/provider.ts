import { readSwapFeeConfig } from "../../fee";
import type { BitgetCredentials } from "../config";
import type { SwapBuild, SwapBuildRequest, SwapProvider, SwapQuote, SwapQuoteRequest } from "../types";
import { bitgetQuote, BITGET_SOLANA_CHAIN, type BitgetRequestOptions } from "./client";
import { BitgetQuoteError } from "./errors";
import { bitgetExecutionBlockers, bitgetRouteBlockers } from "./execution";
import { bitgetPartnerFeeFields, fetchBitgetOrder } from "./order";
import { assertBitgetOrderFresh, bitgetOrderRoute, capBitgetComputeUnitPrice, BitgetRouteError } from "./route";

/**
 * Bitget Wallet adapter. `executable` is true only when no execution blocker stands (fee wallet configured and the
 * router allowlisted). Mints are passed as-is (SOL as the wSOL mint).
 * SoFinance's fee is Bitget's partner `feeRate` on the full input (JSON number `0.001` at 10 bps), paid to the main fee wallet,
 * so the quoted output is net of the same fee Jupiter takes with `platformFeeBps`. Bitget's own platform fee (about
 * 3 bps on same-chain swaps) stays inside `toAmount`. A missing fee wallet fails closed and does not request a quote.
 */
export function createBitgetSwapProvider(
  credentials: BitgetCredentials | null,
  options: Omit<BitgetRequestOptions, "credentials" | "signal">,
): SwapProvider {
  async function quote(request: SwapQuoteRequest): Promise<SwapQuote> {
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
  }

  return {
    id: "bitget",
    quote,
    async build(request: SwapBuildRequest): Promise<SwapBuild> {
      const orderRequest = request.bitget;
      if (!orderRequest) throw new BitgetQuoteError("invalid_response", "Bitget build requires the wallet accounts and minimum output");
      if (!credentials) throw new BitgetQuoteError("not_configured", "BGW_API_KEY / BGW_API_SECRET not set");
      const quoted = orderRequest.quote ?? await quote({
        inputMint: request.inputMint, outputMint: request.outputMint, amount: request.amount, feeBps: request.feeBps, signal: request.signal,
      });
      if (!quoted.executable || !quoted.market) throw new Error("Bitget quote is not executable");
      const order = await fetchBitgetOrder({
        wallet: request.wallet, inputMint: request.inputMint, outputMint: request.outputMint, inAmount: request.amount,
        market: orderRequest.market, minOut: orderRequest.minOutAtLeast, feeBps: request.feeBps, feeWallet: orderRequest.feeWallet,
      }, { ...options, credentials, signal: request.signal });
      const route = bitgetOrderRoute(order, {
        wallet: request.wallet, inputMint: request.inputMint, outputMint: request.outputMint, inAmount: request.amount,
        inputAccount: orderRequest.inputAccount, outputAccount: orderRequest.outputAccount, minOutAtLeast: orderRequest.minOutAtLeast,
      });
      const blockers = bitgetRouteBlockers(route, {
        recipient: orderRequest.feeWallet, feeAccount: orderRequest.feeAccount, feeBps: request.feeBps, feeAmount: orderRequest.feeAmount,
      });
      if (blockers.length) throw new BitgetRouteError(blockers[0]!, `Bitget route blocked: ${blockers.join(",")}`);
      return {
        provider: "bitget", quote: quoted, route, minOut: BigInt(route.otherAmountThreshold), feeCollection: "partner",
        assertSignable() { assertBitgetOrderFresh(route); },
        capComputeUnitPrice: capBitgetComputeUnitPrice,
      };
    },
  };
}

/** @see createBitgetSwapProvider */
export const createBitgetQuoteProvider = createBitgetSwapProvider;
