import { readSwapFeeConfig } from "../../fee";
import { SLIPPAGE_BPS } from "../../../ids";
import type { BitgetCredentials } from "../config";
import type { SwapBuild, SwapBuildRequest, SwapProvider, SwapQuote, SwapQuoteRequest } from "../types";
import { bitgetQuote, freshBitgetQuote, rememberBitgetQuote, BITGET_SOLANA_CHAIN, type BitgetQuoteData, type BitgetRequestOptions } from "./client";
import { BitgetQuoteError } from "./errors";
import { bitgetExecutionBlockers, bitgetRouteBlockers } from "./execution";
import { bitgetPartnerFeeFields, fetchBitgetOrder } from "./order";
import { assertBitgetOrderFresh, bitgetOrderRoute, capBitgetComputeUnitPrice, BitgetRouteError } from "./route";

function bitgetQuoteCacheKey(request: { inputMint: string; outputMint: string; amount: bigint; feeBps: number }, feeWallet: string): string {
  return `${request.inputMint}|${request.outputMint}|${request.amount.toString()}|${request.feeBps}|${feeWallet}`;
}

function quoteFromBitgetData(amount: bigint, data: BitgetQuoteData): SwapQuote {
  return {
    provider: "bitget", inAmount: amount, outAmount: data.toAmount,
    executable: bitgetExecutionBlockers().length === 0, priceImpactPct: null, market: data.market,
  };
}

/** The order minimum is the caller's confirmed minimum when that is stricter than the quote minus slippage. */
function bitgetOrderMinOut(quoted: SwapQuote, requested?: bigint): bigint {
  const floor = quoted.outAmount * BigInt(10_000 - SLIPPAGE_BPS) / 10_000n;
  if (floor <= 0n) throw new Error("Bitget quote output is too small");
  return requested !== undefined && requested > floor ? requested : floor;
}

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
    const quoted = quoteFromBitgetData(request.amount, data);
    if (quoted.executable && quoted.market && fee.wallet) {
      rememberBitgetQuote(bitgetQuoteCacheKey(request, fee.wallet.toBase58()), data, (options.now ?? Date.now)());
    }
    return quoted;
  }

  /** A quote this process just fetched for the same pair, amount, and fee. Build reuses it instead of quoting again. */
  function reusableQuote(request: SwapQuoteRequest): SwapQuote | null {
    const fee = readSwapFeeConfig();
    if (!fee.wallet) return null;
    const data = freshBitgetQuote(bitgetQuoteCacheKey(request, fee.wallet.toBase58()), (options.now ?? Date.now)());
    if (!data?.market) return null;
    const quoted = quoteFromBitgetData(request.amount, data);
    return quoted.executable && quoted.market ? quoted : null;
  }

  return {
    id: "bitget",
    fallback: false,
    ready() {
      if (!credentials) return { ready: false, reason: "not_configured" };
      const blockers = bitgetExecutionBlockers();
      if (blockers.length) return { ready: false, reason: blockers.join(",") };
      return { ready: true, reason: "" };
    },
    executionBlockers: () => bitgetExecutionBlockers(),
    canBuild: (swapQuote) => Boolean(swapQuote.executable && swapQuote.market),
    failureReason(error) {
      if (error instanceof BitgetRouteError) return error.reason;
      if (error instanceof BitgetQuoteError) return error.reason;
      return null;
    },
    executedLog: () => ({ bitgetOwnFeeBps: 3, totalFeeBps: 13 }),
    failureLog: (reason) => ({ bitgetFailure: reason }),
    quote,
    async build(request: SwapBuildRequest): Promise<SwapBuild> {
      const { inputAccount, outputAccount, feeAccount, feeWallet, feeAmount } = request;
      if (!inputAccount || !outputAccount || !feeAccount || !feeWallet || feeAmount === undefined) {
        throw new BitgetQuoteError("invalid_response", "Bitget build requires the wallet accounts and minimum output");
      }
      if (!credentials) throw new BitgetQuoteError("not_configured", "BGW_API_KEY / BGW_API_SECRET not set");
      const quoted = request.quote ?? reusableQuote({
        inputMint: request.inputMint, outputMint: request.outputMint, amount: request.amount, feeBps: request.feeBps, signal: request.signal,
      }) ?? await quote({
        inputMint: request.inputMint, outputMint: request.outputMint, amount: request.amount, feeBps: request.feeBps, signal: request.signal,
      });
      const market = quoted.market;
      if (!quoted.executable || !market) throw new Error("Bitget quote is not executable");
      const minOutAtLeast = bitgetOrderMinOut(quoted, request.minOutAtLeast);
      const order = await fetchBitgetOrder({
        wallet: request.wallet, inputMint: request.inputMint, outputMint: request.outputMint, inAmount: request.amount,
        market, minOut: minOutAtLeast, feeBps: request.feeBps, feeWallet,
      }, { ...options, credentials, signal: request.signal });
      const route = bitgetOrderRoute(order, {
        wallet: request.wallet, inputMint: request.inputMint, outputMint: request.outputMint, inAmount: request.amount,
        inputAccount, outputAccount, minOutAtLeast,
      });
      const blockers = bitgetRouteBlockers(route, { recipient: feeWallet, feeAccount, feeBps: request.feeBps, feeAmount });
      if (blockers.length) throw new BitgetRouteError(blockers[0]!, `Bitget route blocked: ${blockers.join(",")}`);
      return {
        provider: "bitget", quote: quoted, route, minOut: BigInt(route.otherAmountThreshold), feeCollection: "partner",
        reportedPriceImpact: null, checkTokenControl: true, missingLimitMessage: "Bitget order is missing its compute-unit limit",
        assertSignable() { assertBitgetOrderFresh(route); },
        capComputeUnitPrice: capBitgetComputeUnitPrice,
      };
    },
  };
}

/** @see createBitgetSwapProvider */
export const createBitgetQuoteProvider = createBitgetSwapProvider;
