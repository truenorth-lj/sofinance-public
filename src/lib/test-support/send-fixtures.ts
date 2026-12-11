// App-side send fixtures: the engine's shared fixtures (keypairs, transaction builders, fake connection,
// summary stubs) plus the wallet-return rewrites (Phantom ComputeBudget + Lighthouse, tampering) that only the
// app's send and verification paths exercise. Everything here is local and never holds a real secret or key.
import {
  ComputeBudgetProgram, PublicKey, SystemProgram, TransactionInstruction, TransactionMessage, VersionedTransaction,
} from "@solana/web3.js";
import { LIGHTHOUSE_PROGRAM_ID } from "@sofinance/engine/wallet-returned-tx";

export * from "@sofinance/engine/test-support/send-fixtures";
export { LIGHTHOUSE_PROGRAM_ID };

/**
 * Lighthouse instructions as Phantom returns them on mainnet (bytes copied from a mainnet transaction
 * that Phantom guarded): `AssertAccountData` on one account (data 02 00 10 07 e4dd1363 07000000 05) and
 * a no-account `AssertSysvarClock` (data 0f 00 00 fbeda21b 00000000 05). Phantom puts them right after
 * its ComputeBudget instructions, before ours.
 */
function phantomLighthouseInstructions(assertedAccount: PublicKey): TransactionInstruction[] {
  return [
    new TransactionInstruction({ programId: LIGHTHOUSE_PROGRAM_ID, keys: [{ pubkey: assertedAccount, isSigner: false, isWritable: false }],
      data: Buffer.from("02001007e4dd13630700000005", "hex") }),
    new TransactionInstruction({ programId: LIGHTHOUSE_PROGRAM_ID, keys: [], data: Buffer.from("0f0000fbeda21b0000000005", "hex") }),
  ];
}

/** Rebuild `tx` the way Phantom returns it on mainnet: its ComputeBudget, then Lighthouse assertions, then our instructions. Caller resigns. */
export function phantomMainnetReturn(tx: VersionedTransaction, assertedAccount: PublicKey) {
  const message = TransactionMessage.decompile(tx.message);
  const core = message.instructions.filter((ix) => !ix.programId.equals(ComputeBudgetProgram.programId));
  return new VersionedTransaction(new TransactionMessage({
    payerKey: message.payerKey,
    recentBlockhash: message.recentBlockhash,
    instructions: [
      ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 }),
      ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 50_000 }),
      ...phantomLighthouseInstructions(assertedAccount),
      ...core,
    ],
  }).compileToV0Message());
}

/**
 * Rebuild `tx` the way Phantom does: replace ComputeBudget, insert a Lighthouse ix
 * between remaining instructions, and leave core program ixs intact. Caller resigns.
 */
export function phantomRewriteTransaction(tx: VersionedTransaction) {
  const message = TransactionMessage.decompile(tx.message);
  const core = message.instructions.filter((ix) => !ix.programId.equals(ComputeBudgetProgram.programId)
    && !ix.programId.equals(LIGHTHOUSE_PROGRAM_ID));
  const split = Math.min(1, core.length);
  return new VersionedTransaction(new TransactionMessage({
    payerKey: message.payerKey,
    recentBlockhash: message.recentBlockhash,
    instructions: [
      ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 }),
      ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 50_000 }),
      ...core.slice(0, split),
      new TransactionInstruction({
        programId: LIGHTHOUSE_PROGRAM_ID,
        keys: [],
        data: Buffer.from([7]),
      }),
      ...core.slice(split),
    ],
  }).compileToV0Message());
}

/** Change the first SystemProgram transfer's lamports. Caller resigns. */
export function tamperTransferLamports(tx: VersionedTransaction, lamports: number) {
  const message = TransactionMessage.decompile(tx.message);
  const instructions = message.instructions.map((ix) => {
    if (!ix.programId.equals(SystemProgram.programId) || ix.keys.length < 2) return ix;
    return SystemProgram.transfer({ fromPubkey: message.payerKey, toPubkey: ix.keys[1]!.pubkey, lamports });
  });
  return new VersionedTransaction(new TransactionMessage({
    payerKey: message.payerKey, recentBlockhash: message.recentBlockhash, instructions,
  }).compileToV0Message());
}

/** Rebuild `tx` with an extra instruction (Phantom Lighthouse / compute-budget style). Caller resigns. */
export function appendWalletExtraInstruction(
  tx: VersionedTransaction,
  extra: TransactionInstruction = new TransactionInstruction({
    programId: LIGHTHOUSE_PROGRAM_ID,
    keys: [],
    data: Buffer.from([1]),
  }),
) {
  const message = TransactionMessage.decompile(tx.message);
  return new VersionedTransaction(new TransactionMessage({
    payerKey: message.payerKey,
    recentBlockhash: message.recentBlockhash,
    instructions: [...message.instructions, extra],
  }).compileToV0Message());
}
