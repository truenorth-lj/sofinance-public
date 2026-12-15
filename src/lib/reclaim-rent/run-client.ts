import type { VersionedTransaction } from "@solana/web3.js";
import type { ReclaimItem } from "./model";
import { netRentLamports } from "./selection";
import { isWalletRejection } from "@/lib/tx-pipeline/errors";
import type { ReclaimConfirmation, ReclaimPrepared, ReclaimSummary } from "./types";

export type ReclaimProgress = { stage: "preparing" } | { stage: "signing" | "confirming"; index: number; total: number };
export type ReclaimProblem = "rejected" | "expired" | "manual-review" | "failed" | "stale";
export type ReclaimRunResult = {
  closedIds: string[]; reclaimedLamports: number; failedIds: string[]; signatures: string[]; problem: ReclaimProblem | null;
};

export type ReclaimRunDeps = {
  prepare: (wallet: string, ids: string[]) => Promise<ReclaimPrepared>;
  decode: (base64: string) => VersionedTransaction;
  sign: (transaction: VersionedTransaction) => Promise<VersionedTransaction>;
  encode: (transaction: VersionedTransaction) => string;
  broadcast: (input: { wallet: string; summary: ReclaimSummary; permit: string; unsignedTransaction: string; signedTransaction: string }) => Promise<string>;
  /** The signature the wallet put on a signed transaction (used to look a send up when the broadcast call failed). */
  signatureOf: (transaction: VersionedTransaction) => string;
  confirm: (wallet: string, summary: ReclaimSummary, signature: string) => Promise<ReclaimConfirmation>;
  sleep: (ms: number) => Promise<void>;
};

const POLL_MS = 2_500, POLL_ATTEMPTS = 48, AFTER_ERROR_ATTEMPTS = 6;

async function settle(deps: ReclaimRunDeps, wallet: string, summary: ReclaimSummary, signature: string, attempts: number): Promise<ReclaimConfirmation["status"]> {
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      const { status } = await deps.confirm(wallet, summary, signature);
      if (status !== "pending") return status;
    } catch { /* a failed lookup is retried; the transaction is never resent */ }
    await deps.sleep(POLL_MS);
  }
  return "pending";
}

/**
 * Prepare, then for each transaction: wallet approval, send, and (after all are sent) a finalized check that its required
 * accounts are gone. A step the user cancels or that fails stops the run; the steps already confirmed stay counted.
 * A transaction is never signed twice and never resent: a broadcast error is followed by a lookup of the signed signature.
 */
export async function runReclaim(deps: ReclaimRunDeps, wallet: string, ids: string[], onProgress: (progress: ReclaimProgress) => void): Promise<ReclaimRunResult> {
  const result: ReclaimRunResult = { closedIds: [], reclaimedLamports: 0, failedIds: [], signatures: [], problem: null };
  const closedItems: ReclaimItem[] = [];
  onProgress({ stage: "preparing" });
  const prepared = await deps.prepare(wallet, ids);
  result.failedIds.push(...prepared.failed);
  if (prepared.failed.length || prepared.gone.length) result.problem = "stale";
  const total = prepared.transactions.length;
  const sent: { summary: ReclaimSummary; signature: string }[] = [];
  const unsentIds = (from: number) => prepared.transactions.slice(from).flatMap(({ summary }) => summary.items.map((item) => item.id));
  for (const [position, { summary, permit, unsignedTransaction }] of prepared.transactions.entries()) {
    onProgress({ stage: "signing", index: position + 1, total });
    let signed: VersionedTransaction;
    try { signed = await deps.sign(deps.decode(unsignedTransaction)); }
    catch (error) {
      result.problem = isWalletRejection(error) ? "rejected" : "failed";
      result.failedIds.push(...unsentIds(position));
      break;
    }
    const signedTransaction = deps.encode(signed);
    try {
      const signature = await deps.broadcast({ wallet, summary, permit, unsignedTransaction, signedTransaction });
      sent.push({ summary, signature });
    } catch {
      // The send may still have reached the network: look the signed transaction up before calling the step failed.
      const status = await settle(deps, wallet, summary, deps.signatureOf(signed), AFTER_ERROR_ATTEMPTS);
      if (status === "success") sent.push({ summary, signature: deps.signatureOf(signed) });
      else { result.problem = status === "expired" ? "expired" : status === "failed" ? "failed" : "manual-review"; result.failedIds.push(...unsentIds(position)); break; }
    }
  }
  for (const [position, { summary, signature }] of sent.entries()) {
    onProgress({ stage: "confirming", index: position + 1, total });
    const status = await settle(deps, wallet, summary, signature, POLL_ATTEMPTS);
    result.signatures.push(signature);
    if (status === "success") {
      result.closedIds.push(...summary.items.map((item) => item.id));
      closedItems.push(...summary.items);
    } else {
      result.failedIds.push(...summary.items.map((item) => item.id));
      result.problem = status === "expired" ? "expired" : status === "failed" ? "failed" : "manual-review";
    }
  }
  // Net of the rent of any main account the sweeps had to create, counted once across all transactions.
  result.reclaimedLamports = netRentLamports(closedItems);
  return result;
}
