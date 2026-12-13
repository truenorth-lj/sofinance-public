import { ComputeBudgetProgram, TransactionInstruction } from "@solana/web3.js";
import { WALLET_PRIORITY_FEE_CEILING_LAMPORTS } from "../../../wallet-priority-fee";
import { SLIPPAGE_BPS } from "../../../ids";
import type { BuildRoute } from "../../jupiter";
import type { BitgetOrder } from "./order";

/**
 * Bitget Wallet's Solana swap router, the only non-ComputeBudget program in its Instruction Mode orders
 * (seen 2026-12-10 for USDC -> NVDAx). Upgradeable. LJ approved it on 2026-12-14 for homepage Buy, so it is
 * in ALLOWED_SWAP_PROGRAM_IDS. Homepage Buy still simulates the wallet's debit and credit before signing.
 */
export const BITGET_ROUTER_PROGRAM_ID = "s7SunwrPG5SbViEKiViaDThPRJxkkTrNx2iRPN3exNC";
/** An order with less time than this left is not returned for signing: the user still has to review and sign it. */
export const BITGET_ORDER_MIN_REMAINING_MS = 45_000;

export type BitgetRouteFailure =
  | "route_shape" | "route_mismatch" | "non_wallet_signer" | "min_out" | "recipient" | "expired" | "delegate"
  | "partner_fee_not_applied" | "router_not_allowlisted";

export class BitgetRouteError extends Error {
  constructor(readonly reason: BitgetRouteFailure, message: string) {
    super(message);
    this.name = "BitgetRouteError";
  }
}

/**
 * Partner-fee fields Bitget echoed on the order. Null fields were omitted.
 * This is not copied from our request: a missing echo is not proof the fee was applied.
 */
export type BitgetPartnerFee = { feeRate: string | null; recipient: string | null; amount: string | null };

/** Signed priority fee ceiling for a Bitget Buy, the same 0.01 SOL cap as a wallet-raised priority fee. */
export const BITGET_PRIORITY_FEE_CAP_LAMPORTS = WALLET_PRIORITY_FEE_CEILING_LAMPORTS;
const SET_COMPUTE_UNIT_PRICE = 3;

/** A Bitget order in the BuildRoute shape our transaction builders and guards consume. */
export type BitgetRoute = BuildRoute & {
  provider: "bitget";
  orderId: string;
  expiresAt: number;
  providerFee: BitgetOrder["providerFee"];
  /** Echoed by Bitget when present. A missing echo is not proof the fee was applied. */
  partnerFee: BitgetPartnerFee | null;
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

const TOKEN_PROGRAMS = new Set([
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
]);

/** Top-level SPL Approve / ApproveChecked / SetAuthority. The router must not grant a delegate. */
export function assertNoBitgetDelegateInstructions(instructions: { programId: string; data: string }[]) {
  for (const ix of instructions) {
    if (!TOKEN_PROGRAMS.has(ix.programId)) continue;
    const op = Buffer.from(ix.data, "base64")[0];
    if (op === 4 || op === 6 || op === 13) {
      throw new BitgetRouteError("delegate", "Bitget order must not approve a delegate or change a token authority");
    }
  }
}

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
  assertNoBitgetDelegateInstructions(order.instructions);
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
    partnerFee: order.partnerFee,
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

function readU64LE(data: Uint8Array, offset: number): bigint {
  let value = 0n;
  for (let index = 0; index < 8; index++) value += BigInt(data[offset + index]!) << BigInt(8 * index);
  return value;
}

/** Micro-lamports on a SetComputeUnitPrice instruction. Malformed price data is refused. */
export function readBitgetComputeUnitPrice(data: Uint8Array): bigint | null {
  if (data[0] !== SET_COMPUTE_UNIT_PRICE) return null;
  if (data.length < 9) throw new BitgetRouteError("route_shape", "Bitget compute unit price is malformed");
  return readU64LE(data, 1);
}

/**
 * Largest micro-lamport price whose priority fee stays within the cap:
 * `ceil(units * price / 1_000_000) <= capLamports`.
 */
export function maxBitgetComputeUnitPrice(units: number, capLamports = BITGET_PRIORITY_FEE_CAP_LAMPORTS): bigint {
  if (!Number.isInteger(units) || units <= 0) throw new BitgetRouteError("route_shape", "Bitget compute unit limit is missing");
  return capLamports * 1_000_000n / BigInt(units);
}

/** Replace a SetComputeUnitPrice above the cap. A price already within the cap is left unchanged. */
export function capBitgetComputeUnitPrice(ix: TransactionInstruction, units: number, capLamports = BITGET_PRIORITY_FEE_CAP_LAMPORTS): TransactionInstruction {
  if (!ix.programId.equals(ComputeBudgetProgram.programId)) return ix;
  const price = readBitgetComputeUnitPrice(ix.data);
  if (price === null) return ix;
  const max = maxBitgetComputeUnitPrice(units, capLamports);
  if (price <= max) return ix;
  const data = Buffer.alloc(9);
  data[0] = SET_COMPUTE_UNIT_PRICE;
  data.writeBigUInt64LE(max, 1);
  return new TransactionInstruction({ programId: ix.programId, keys: ix.keys, data });
}
