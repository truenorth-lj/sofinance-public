import { SLIPPAGE_BPS } from "../../../ids";
import type { ApiInstruction } from "../../jupiter";
import { bitgetAmount, bitgetResponseData, bitgetSwapOrderPayload, BITGET_SOLANA_CHAIN, type BitgetRequestOptions, type BitgetSwapBody } from "./client";
import { BitgetQuoteError } from "./errors";
import type { BitgetPartnerFee } from "./route";

/** A Bitget Instruction Mode order (`/pro/swap`, v0, smallest units), validated but not yet checked against a request. */
export type BitgetOrder = {
  id: string;
  market: string;
  outAmount: bigint;
  /** Bitget's on-chain minimum output. */
  minAmount: bigint;
  /** Epoch ms after which Bitget refuses the order (receipt time + `deadline` seconds). */
  expiresAt: number;
  instructions: ApiInstruction[];
  lookupTables: string[];
  /** Bitget's own fee kept from the swap (`swapFee.feeRate`, about 3 bps same-chain), separate from our partner `feeRate`. */
  providerFee: { bps: number; mint: string } | null;
  /** Raw `priceImpact`; Bitget does not document whether it is a fraction or a percent, so it is not used for limits. */
  priceImpact: string | null;
  /**
   * Partner-fee fields echoed on the order (`feeRate`, `feeRecipientAddress`, `feeAmount`).
   * Null when Bitget omitted all of them. `swapFee` is Bitget's own platform fee and is not this.
   */
  partnerFee: BitgetPartnerFee | null;
};

const fail = (message: string): never => { throw new BitgetQuoteError("invalid_response", message); };

function readInstruction(value: unknown): ApiInstruction {
  const ix = value && typeof value === "object" ? value as Record<string, unknown> : null;
  if (!ix || typeof ix.programId !== "string" || typeof ix.data !== "string" || !Array.isArray(ix.accounts)) fail("Bitget order has a malformed instruction");
  const accounts = (ix!.accounts as unknown[]).map(account => {
    const key = account && typeof account === "object" ? account as Record<string, unknown> : null;
    if (!key || typeof key.pubkey !== "string" || typeof key.isSigner !== "boolean" || typeof key.isWritable !== "boolean") {
      return fail("Bitget order has a malformed instruction account");
    }
    return { pubkey: key.pubkey, isSigner: key.isSigner, isWritable: key.isWritable };
  });
  return { programId: ix!.programId as string, accounts, data: ix!.data as string };
}

function optionalText(value: unknown): string | null {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "string" && value.trim()) return value.trim();
  return null;
}

/** Top-level partner-fee echo. Absent fields stay null; `swapFee` is not read here. */
export function readBitgetPartnerFee(data: Record<string, unknown>): BitgetPartnerFee | null {
  const feeRate = optionalText(data.feeRate);
  const recipient = optionalText(data.feeRecipientAddress);
  const amountRaw = optionalText(data.feeAmount);
  const amount = amountRaw && /^\d+$/.test(amountRaw) ? amountRaw : null;
  if (feeRate === null && recipient === null && amount === null) return null;
  return { feeRate, recipient, amount };
}

function readProviderFee(value: unknown): BitgetOrder["providerFee"] {
  const fee = value && typeof value === "object" ? value as Record<string, unknown> : null;
  const rate = Number(fee?.feeRate);
  if (!fee || typeof fee.feeContract !== "string" || !Number.isFinite(rate) || rate < 0) return null;
  return { bps: Math.round(rate * 10_000 * 100) / 100, mint: fee.feeContract };
}

/** Validates a `/pro/swap` response we requested as v0 / rich / wei. `receivedAt` starts the order deadline. */
export function readBitgetOrder(payload: unknown, receivedAt: number): BitgetOrder {
  const data = bitgetResponseData(payload, "order");
  if (typeof data.id !== "string" || !data.id) fail("Bitget order has no id");
  if (typeof data.market !== "string" || !data.market) fail("Bitget order has no market");
  if (data.version !== undefined && data.version !== "v0") fail("Bitget order is not a v0 transaction");
  const deadline = data.deadline;
  if (typeof deadline !== "number" || !Number.isFinite(deadline) || deadline <= 0) fail("Bitget order has no deadline");
  if (!Array.isArray(data.instructionLists) || data.instructionLists.length === 0) fail("Bitget order has no instructions");
  const tables = data.addressLookupTableAccount ?? [];
  if (!Array.isArray(tables) || tables.some(table => typeof table !== "string")) fail("Bitget order has malformed lookup tables");
  return {
    id: data.id as string, market: data.market as string,
    outAmount: bitgetAmount(data, "outAmount"), minAmount: bitgetAmount(data, "minAmount"),
    expiresAt: receivedAt + (deadline as number) * 1_000,
    instructions: (data.instructionLists as unknown[]).map(readInstruction),
    lookupTables: tables as string[],
    providerFee: readProviderFee(data.swapFee),
    priceImpact: typeof data.priceImpact === "string" ? data.priceImpact : null,
    partnerFee: readBitgetPartnerFee(data),
  };
}

export type BitgetOrderRequest = {
  wallet: string; inputMint: string; outputMint: string;
  /** Full input the wallet spends (smallest unit), partner fee included. */
  inAmount: bigint;
  /** Market from Bitget's quote. */
  market: string;
  /** Minimum output to put on chain (smallest unit). */
  minOut: bigint;
  /** SoFinance swap fee in bps. 10 becomes partner `feeRate` `"0.001"`. */
  feeBps: number;
  /** `SOFINANCE_FEE_WALLET` main address. Bitget credits the partner fee here, not to a token account. */
  feeWallet: string;
};

/**
 * Partner `feeRate` string Bitget's instruction-mode API accepts: `bps / 10_000`, trailing zeros removed.
 * The shared default swap fee (10 bps) is `"0.001"`. Bitget keeps none of this fee.
 */
export function bitgetPartnerFeeRate(bps: number): string {
  if (!Number.isInteger(bps) || bps <= 0 || bps > 10_000) {
    throw new BitgetQuoteError("invalid_response", "Bitget partner fee bps must be a positive integer up to 10000");
  }
  const fraction = (bps % 10_000).toString().padStart(4, "0").replace(/0+$/, "");
  const whole = Math.floor(bps / 10_000);
  return fraction.length ? `${whole}.${fraction}` : String(whole);
}

/** Real-time partner fee fields. The recipient is the main fee wallet Bitget has whitelisted. */
export function bitgetPartnerFeeFields(fee: { bps: number; wallet: string }): Pick<BitgetSwapBody, "feeRate" | "feeRecipientEnabled" | "feeRecipientAddress"> {
  if (!fee.wallet) throw new BitgetQuoteError("invalid_response", "Bitget partner fee wallet is missing");
  return { feeRate: bitgetPartnerFeeRate(fee.bps), feeRecipientEnabled: true, feeRecipientAddress: fee.wallet };
}

/** Order body: the wallet sends and receives, partner fee is our bps rate, slippage is SoFinance's SLIPPAGE_BPS. */
export function bitgetSwapBody(request: BitgetOrderRequest): BitgetSwapBody {
  if (request.inAmount <= 0n || request.minOut <= 0n) throw new BitgetQuoteError("invalid_response", "Bitget order amounts must be positive");
  return {
    fromChain: BITGET_SOLANA_CHAIN, toChain: BITGET_SOLANA_CHAIN, fromContract: request.inputMint, toContract: request.outputMint,
    fromAmount: request.inAmount.toString(), amountUnit: "wei", ...bitgetPartnerFeeFields({ bps: request.feeBps, wallet: request.feeWallet }),
    fromAddress: request.wallet, toAddress: request.wallet, market: request.market,
    slippage: SLIPPAGE_BPS / 100, toMinAmount: request.minOut.toString(), requestMod: "rich", solTxVersion: "v0",
  };
}

/**
 * Asks Bitget for an unsigned order and validates it. Creates a Bitget order id (it expires on its own) but sends
 * nothing on chain. Callers must check `bitgetExecutionBlockers()` first so no order is created while the partner fee
 * wallet is missing or the router cannot execute.
 */
export async function fetchBitgetOrder(request: BitgetOrderRequest, options: BitgetRequestOptions): Promise<BitgetOrder> {
  const payload = await bitgetSwapOrderPayload(bitgetSwapBody(request), options);
  return readBitgetOrder(payload, (options.now ?? Date.now)());
}
