import "server-only";

import { MIN_SOL_LAMPORTS } from "@sofinance/engine/ids";
import { addSolNeed } from "./add-sol-budget";
import { DexError } from "./errors";
import { assertDepositInputBalance } from "./native-sol-input";
import { sol } from "./solana-step.server";

export { addSolNeed } from "./add-sol-budget";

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
