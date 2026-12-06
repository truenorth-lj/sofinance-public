import "server-only";

import { MIN_SOL_LAMPORTS } from "@sofinance/engine/ids";
import { DexError } from "./errors";
import { assertDepositInputBalance } from "./native-sol-input";
import { SIGNATURE_LAMPORTS, sol } from "./solana-step.server";

/**
 * SOL an Add-to-position needs in the wallet before it is built: the new token accounts' rent and the temporary swap
 * accounts (`allowanceLamports`), the base fee of the one signature, and the {@link MIN_SOL_LAMPORTS} reserve every
 * check leaves in the wallet. One shared sum, so Meteora, Orca and Byreal cannot drift apart again (PR #594 follow-up).
 * A native-SOL deposit comes out of the same SOL on top of this (see {@link assertAddSolBudget}).
 */
export const addSolNeed = (allowanceLamports: bigint, reserveLamports: bigint = BigInt(MIN_SOL_LAMPORTS)): bigint =>
  allowanceLamports + SIGNATURE_LAMPORTS + reserveLamports;

/**
 * The Add's balance check: the input covers the amount (the token account, or for native SOL the wallet's SOL plus
 * the need above), and the wallet holds the whole {@link addSolNeed} even when the input is a token. Throws
 * `INSUFFICIENT_FUNDS` with the amounts spelled out; nothing has been built or sent yet.
 */
export function assertAddSolBudget(input: {
  inputMint: string; amount: bigint; tokenBalance: bigint; walletLamports: bigint; allowanceLamports: bigint;
}): void {
  const need = addSolNeed(input.allowanceLamports);
  // Native SOL: the deposit itself comes out of the same SOL (the error names both parts).
  assertDepositInputBalance({ inputMint: input.inputMint, amount: input.amount, tokenBalance: input.tokenBalance, walletLamports: input.walletLamports, solNeedLamports: need });
  if (input.walletLamports < need) {
    throw new DexError("INSUFFICIENT_FUNDS", `Not enough SOL: this add needs about ${sol(need)} SOL (network fees, temporary swap accounts and a ${sol(BigInt(MIN_SOL_LAMPORTS))} SOL reserve); your wallet has ${sol(input.walletLamports)} SOL.`);
  }
}
