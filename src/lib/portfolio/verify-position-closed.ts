import { observeTransaction, type ObservedTransaction } from "@/lib/dex/venue-programs";

export { observeTransaction };

export type CloseRejection = "bad_signature" | "wrong_signer" | "wrong_program" | "position_still_open";

export type CloseVerdict =
  | { ok: true; closedAt: Date }
  | { ok: false; reason: CloseRejection };

/**
 * A close counts only when this wallet signed the transaction, is the close or burn
 * authority, and the position account is gone. An account that still exists, even with
 * zero liquidity, stays open so a later deposit can still sync. Listing the accounts
 * on some other instruction is not a close.
 */
export function assessPositionClose(input: {
  wallet: string;
  positionMint: string;
  positionAccount: string;
  programId: string;
  transaction: ObservedTransaction | null;
  account: { owner: string; data: Uint8Array } | null;
}): CloseVerdict {
  const tx = input.transaction;
  if (!tx) return { ok: false, reason: "bad_signature" };
  if (!tx.signers.includes(input.wallet)) return { ok: false, reason: "wrong_signer" };
  if (!tx.closesPosition(input.positionMint)) return { ok: false, reason: "wrong_program" };
  if (tx.closeAuthority(input.positionMint) !== input.wallet) return { ok: false, reason: "wrong_signer" };
  if (input.account) return { ok: false, reason: "position_still_open" };
  return { ok: true, closedAt: new Date(tx.blockTime * 1000) };
}
