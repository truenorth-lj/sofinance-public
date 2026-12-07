import { isVenueProgram, observeTransaction, positionAccountLiquidity, type ObservedTransaction } from "@/lib/dex/venue-programs";

export { observeTransaction };

export type CloseRejection = "bad_signature" | "wrong_signer" | "wrong_program" | "position_still_open";

export type CloseVerdict =
  | { ok: true; closedAt: Date }
  | { ok: false; reason: CloseRejection };

/**
 * A close is accepted only when `transaction` (from getTransaction at confirmed, which includes
 * finalized) succeeded, was signed by `wallet`, touches this venue program and the position
 * mint and account, and the position account is gone or holds no liquidity. `closedAt` is the
 * transaction's block time.
 */
export function assessPositionClose(input: {
  wallet: string;
  positionMint: string;
  positionAccount: string;
  programId: string;
  transaction: ObservedTransaction | null;
  /** Null when the position account no longer exists. */
  account: { owner: string; data: Uint8Array } | null;
}): CloseVerdict {
  const tx = input.transaction;
  if (!tx) return { ok: false, reason: "bad_signature" };
  if (!tx.signers.includes(input.wallet)) return { ok: false, reason: "wrong_signer" };
  const called = tx.instructions.some((instruction) => instruction.programId === input.programId
    && (instruction.accounts.includes(input.positionMint) || instruction.accounts.includes(input.positionAccount)));
  const touches = isVenueProgram(input.programId) && called
    && tx.accountKeys.includes(input.programId)
    && tx.accountKeys.includes(input.positionMint)
    && tx.accountKeys.includes(input.positionAccount);
  if (!touches) return { ok: false, reason: "wrong_program" };
  if (input.account) {
    const liquidity = input.account.owner === input.programId
      ? positionAccountLiquidity(input.programId, input.account.data) : null;
    if (liquidity === null || liquidity > 0n) return { ok: false, reason: "position_still_open" };
  }
  return { ok: true, closedAt: new Date(tx.blockTime * 1000) };
}
