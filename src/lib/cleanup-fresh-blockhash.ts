/**
 * Restamp a prepared cleanup batch with a blockhash taken immediately before the wallet signs.
 * Prepare simulates first, so the remaining validity window is already shorter by the time the
 * wallet prompt appears. Instructions, fees and compute budget stay the same.
 */
import "server-only";
import { VersionedTransaction, type Connection } from "@solana/web3.js";
import { restampVersionedTransaction, stampPreparedBlockhash } from "@sofinance/engine/fresh-blockhash";
import { getSigningSecret, getSigningSecrets } from "@sofinance/engine/config/server-env";
import { issueCleanupBatchPermit, parseCleanupBatchSummary, verifyCleanupBatchPermit } from "@/lib/compound-cleanup-batch";
import type { CleanupBatchPrepared, CleanupBatchPreparedTransaction } from "@/lib/compound-cleanup-batch-types";

function permitMatches(wallet: string, item: CleanupBatchPreparedTransaction, message: string) {
  const input = { wallet, summary: item.summary, message };
  return getSigningSecrets().some((secret) => verifyCleanupBatchPermit(secret, input, item.permit));
}

export async function refreshCleanupBatchBlockhash(
  connection: Connection, wallet: string, transactions: CleanupBatchPreparedTransaction[], alreadyClosed: string[] = [],
): Promise<CleanupBatchPrepared> {
  if (!transactions.length) return { wallet, alreadyClosed, transactions, blockhashFetchedAt: Date.now() };
  const latest = await connection.getLatestBlockhash("confirmed");
  const blockhashFetchedAt = Date.now();
  const stamp = stampPreparedBlockhash(latest, blockhashFetchedAt);
  const refreshed: CleanupBatchPreparedTransaction[] = [];
  for (const item of transactions) {
    const summary = await parseCleanupBatchSummary(item.summary, wallet);
    let transaction: VersionedTransaction;
    try { transaction = VersionedTransaction.deserialize(Buffer.from(item.unsignedTransaction, "base64")); }
    catch { throw new Error("Invalid prepared cleanup transaction"); }
    const message = Buffer.from(transaction.message.serialize()).toString("base64");
    if (!permitMatches(wallet, { ...item, summary }, message)) throw new Error("Cleanup transaction authorization mismatch");
    if (transaction.message.recentBlockhash !== summary.blockhash) throw new Error("Cleanup authorization expired or blockhash mismatch");
    const restamped = restampVersionedTransaction(transaction, latest.blockhash);
    const nextSummary = { ...summary, ...stamp, sizeBytes: restamped.serialize().length };
    refreshed.push({
      summary: nextSummary,
      permit: issueCleanupBatchPermit(getSigningSecret(), {
        wallet, summary: nextSummary, message: Buffer.from(restamped.message.serialize()).toString("base64"),
      }),
      unsignedTransaction: Buffer.from(restamped.serialize()).toString("base64"),
    });
  }
  return { wallet, alreadyClosed, transactions: refreshed, blockhashFetchedAt };
}
