/**
 * Checks on what the server prepared and what the wallet signed, before anything is saved or sent. Each throws the
 * same message as before. No React and no requests; the wallet-returned-transaction report is injected.
 */
import { VersionedTransaction } from "@solana/web3.js";
import nacl from "tweetnacl";
import { signedCompoundTransaction, type CompoundReceipt } from "@sofinance/engine/compound-attempt";
import type { CleanupBatchPrepared } from "@/lib/compound-cleanup-batch-types";
import { validBatchSummary } from "@/lib/compound-cleanup-batch-attempt";

type CompoundAccount = CompoundReceipt["compoundAccounts"][number];
/** A prepared transaction to sign, and a copy of its prepared bytes to compare the signed one against. */
type UnsignedCleanup = { tx: VersionedTransaction; preparedSnapshot: VersionedTransaction };
export type SignedCleanup = ReturnType<typeof signedCompoundTransaction>;

/** Every source account of the receipts, which must all belong to `wallet` and not repeat. */
export function cleanupSourceAccounts(receipts: CompoundReceipt[], wallet: string): CompoundAccount[] {
  const accounts = receipts.flatMap(receipt => receipt.compoundAccounts);
  if (receipts.some(receipt => receipt.wallet !== wallet) || new Set(accounts.map(account => account.address)).size !== accounts.length) throw new Error("Cleanup sources do not match wallet");
  return accounts;
}

/**
 * The prepared batch covers exactly the selected accounts (closed already, or in one transaction), each summary is
 * valid and unexpired, and each transaction is one-signer, paid by `wallet`, within size and on its blockhash.
 */
export function unsignedCleanupBatch(prepared: CleanupBatchPrepared, wallet: string, receipts: CompoundReceipt[], accounts: CompoundAccount[]): UnsignedCleanup[] {
  if (prepared.wallet !== wallet || !Array.isArray(prepared.alreadyClosed) || !Array.isArray(prepared.transactions) || prepared.transactions.length > 32) throw new Error("Cleanup preparation mismatch");
  const expected = new Set(accounts.map(account => account.address));
  const seen = new Set<string>();
  for (const address of prepared.alreadyClosed) { if (!expected.has(address) || seen.has(address)) throw new Error("Closed source mismatch"); seen.add(address); }
  const unsigned = prepared.transactions.map(item => {
    if (!item.permit || !validBatchSummary(item.summary, wallet, receipts[0]!.positionMint, receipts[0]!.sourceSignature) ||
      Date.now() >= item.summary.expiresAt) throw new Error("Cleanup simulation is invalid or expired");
    for (const account of item.summary.compoundAccounts) {
      const original = accounts.find(source => source.address === account.address);
      if (!original || seen.has(account.address) || ["seed", "mint", "program", "space"].some(key => original[key as keyof typeof original] !== account[key as keyof typeof account])) throw new Error("Cleanup sources mismatch");
      seen.add(account.address);
    }
    const tx = VersionedTransaction.deserialize(Uint8Array.from(atob(item.unsignedTransaction), ch => ch.charCodeAt(0)));
    if (tx.serialize().length > 1232 || tx.message.header.numRequiredSignatures !== 1 || tx.message.staticAccountKeys[0]?.toBase58() !== wallet ||
      tx.message.recentBlockhash !== item.summary.blockhash) throw new Error("Cleanup transaction payer, size, or blockhash mismatch");
    return { tx, preparedSnapshot: VersionedTransaction.deserialize(tx.serialize()) };
  });
  if (seen.size !== expected.size) throw new Error("Cleanup preparation omitted selected accounts");
  return unsigned;
}

/**
 * The wallet returned one signed transaction per prepared one, each unchanged apart from a valid signature by
 * `wallet` and within size. Quote TTL is not rechecked here: a signed cleanup stays valid until lastValidBlockHeight.
 * `onWalletTxRejected` sees the error when the returned transaction differs.
 */
export function signedCleanupBatch(signed: VersionedTransaction[], unsigned: UnsignedCleanup[], _prepared: CleanupBatchPrepared, wallet: string,
  onWalletTxRejected: (error: unknown) => void): SignedCleanup[] {
  if (!Array.isArray(signed) || signed.length !== unsigned.length) throw new Error("Wallet returned incomplete cleanup signatures");
  return signed.map((tx, index) => {
    let result: SignedCleanup;
    try {
      result = signedCompoundTransaction(tx, unsigned[index]!.preparedSnapshot, wallet);
    } catch (error) {
      onWalletTxRejected(error);
      throw error;
    }
    if (!nacl.sign.detached.verify(tx.message.serialize(), tx.signatures[0]!, tx.message.staticAccountKeys[0]!.toBytes())) throw new Error("Wallet returned an invalid cleanup signature");
    if (tx.serialize().length > 1232) throw new Error("Signed cleanup transaction expired or is oversized");
    return result;
  });
}
