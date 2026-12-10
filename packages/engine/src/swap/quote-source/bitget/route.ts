import { ComputeBudgetProgram } from "@solana/web3.js";
import { SLIPPAGE_BPS } from "../../../ids";
import type { BuildRoute } from "../../jupiter";
import type { BitgetOrder } from "./order";

/**
 * Bitget Wallet's Solana swap router, the only non-ComputeBudget program in its Instruction Mode orders
 * (seen 2026-12-10 for USDC -> NVDAx). Upgradeable; it is NOT in ALLOWED_SWAP_PROGRAM_IDS (LJ decision).
 */
export const BITGET_ROUTER_PROGRAM_ID = "s7SunwrPG5SbViEKiViaDThPRJxkkTrNx2iRPN3exNC";
/** An order with less time than this left is not returned for signing: the user still has to review and sign it. */
export const BITGET_ORDER_MIN_REMAINING_MS = 45_000;

export type BitgetRouteFailure = "route_shape" | "route_mismatch" | "non_wallet_signer" | "min_out" | "recipient" | "expired";

export class BitgetRouteError extends Error {
  constructor(readonly reason: BitgetRouteFailure, message: string) {
    super(message);
    this.name = "BitgetRouteError";
  }
}

/** A Bitget order in the BuildRoute shape our transaction builders and guards consume. */
export type BitgetRoute = BuildRoute & {
  provider: "bitget";
  orderId: string;
  expiresAt: number;
  providerFee: BitgetOrder["providerFee"];
};

export type BitgetRouteRequest = {
  wallet: string;
  inputMint: string;
  outputMint: string;
  inAmount: bigint;
  /** The wallet's input and output token accounts: the swap must debit and credit exactly these. */
  inputAccount: string;
  outputAccount: string;
  /** Lowest on-chain minimum we accept (the minimum the user confirmed, or our slippage floor). */
  minOutAtLeast: bigint;
  now?: number;
};

const COMPUTE_BUDGET = ComputeBudgetProgram.programId.toBase58();

/**
 * Maps a validated Bitget order onto BuildRoute: Bitget's ComputeBudget instructions become
 * `computeBudgetInstructions` (they include a 256 KiB heap frame the router needs), its single router
 * instruction becomes `swapInstruction`, and there is no setup / cleanup (the router creates the output
 * account itself). Refuses anything we cannot check the same way as a Jupiter route.
 */
export function bitgetOrderRoute(order: BitgetOrder, request: BitgetRouteRequest): BitgetRoute {
  const swaps = order.instructions.filter(ix => ix.programId !== COMPUTE_BUDGET);
  if (swaps.length !== 1) throw new BitgetRouteError("route_shape", `Bitget order has ${swaps.length} swap instructions, expected 1`);
  const swapInstruction = swaps[0]!;
  const signers = order.instructions.flatMap(ix => ix.accounts.filter(key => key.isSigner).map(key => key.pubkey));
  if (signers.some(signer => signer !== request.wallet)) throw new BitgetRouteError("non_wallet_signer", "Bitget order needs a signer other than the wallet");
  if (order.minAmount > order.outAmount) throw new BitgetRouteError("route_mismatch", "Bitget minimum output is above its quoted output");
  if (order.minAmount < request.minOutAtLeast) throw new BitgetRouteError("min_out", "Bitget minimum output is below the confirmed minimum");
  const writable = new Set(swapInstruction.accounts.filter(key => key.isWritable).map(key => key.pubkey));
  if (!writable.has(request.inputAccount) || !writable.has(request.outputAccount)) {
    throw new BitgetRouteError("recipient", "Bitget swap does not use the wallet's own input and output accounts");
  }
  assertBitgetOrderFresh(order, request.now);
  return {
    provider: "bitget", orderId: order.id, expiresAt: order.expiresAt, providerFee: order.providerFee,
    platformFee: null, inputMint: request.inputMint, outputMint: request.outputMint,
    inAmount: request.inAmount.toString(), outAmount: order.outAmount.toString(), otherAmountThreshold: order.minAmount.toString(),
    swapMode: "ExactIn", slippageBps: SLIPPAGE_BPS,
    routePlan: [{ percent: 100, bps: 10_000, swapInfo: {
      ammKey: order.market, inputMint: request.inputMint, outputMint: request.outputMint,
      inAmount: request.inAmount.toString(), outAmount: order.outAmount.toString(),
    } }],
    computeBudgetInstructions: order.instructions.filter(ix => ix.programId === COMPUTE_BUDGET),
    setupInstructions: [], swapInstruction, cleanupInstruction: null, otherInstructions: [], tipInstruction: null,
    addressesByLookupTableAddress: Object.fromEntries(order.lookupTables.map(table => [table, []])),
  };
}

/** Bitget refuses an order after its deadline (120 s on Solana). Rebuild or use Jupiter instead of signing a stale one. */
export function assertBitgetOrderFresh(order: Pick<BitgetOrder, "expiresAt">, now = Date.now(), minRemainingMs = BITGET_ORDER_MIN_REMAINING_MS) {
  if (order.expiresAt - now < minRemainingMs) throw new BitgetRouteError("expired", "Bitget order is about to expire");
}
