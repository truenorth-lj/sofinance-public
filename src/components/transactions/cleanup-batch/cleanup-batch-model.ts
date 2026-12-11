/**
 * Pure view model of the compound-cleanup batch: its stages, its copy, which sent transactions still need a
 * confirmation, how confirmations merge into the saved attempt, and the progress line the Compound screen shows.
 * No React, no I/O.
 */
import { batchUnresolved, cleanupBatchProgress, type CleanupBatchAttempt, type CleanupBatchTransaction } from "@/lib/compound-cleanup-batch-attempt";
import type { CleanupBatchConfirmation } from "@/lib/compound-cleanup-batch-types";

/**
 * The batch's own stages. It confirms after broadcasting ("confirming") instead of the shared tx-flow "checking", and
 * stays busy while it confirms, so it keeps its own names rather than `transactions/tx-flow/tx-flow-stage`.
 */
export type CleanupBatchStage = "preparing" | "wallet" | "broadcasting" | "confirming";

export const CLEANUP_NOT_READY = "The cleanup can't start yet: another transaction is still being checked or local records need verification.";
export const CLEANUP_TAB_CHANGED = "Cleanup paused because another tab changed the transaction record. Reload and verify the other tab's transaction before continuing.";
export const CLEANUP_RECORDS_NEED_VERIFICATION = "Local cleanup signatures need verification before starting another operation.";
export const CLEANUP_RECORDS_UNREADABLE = "Unable to read saved cleanup signatures.";

const CHECKING_MESSAGE = "Checking signed cleanup transactions. Temporary connection errors retry automatically; no further signature is needed.";

/** Sent transactions to confirm: the pending ones, plus the manual-review ones when `includeReview`. */
export function confirmableTransactions(attempt: CleanupBatchAttempt, includeReview: boolean): CleanupBatchTransaction[] {
  return attempt.transactions.filter(tx => !tx.unsent && (tx.status === "pending" || includeReview && tx.status === "manual-review"));
}

/** The key the background poll restarts on: the signatures of the sent transactions still pending. */
export function pendingPollKey(attempt: CleanupBatchAttempt | null): string {
  return attempt?.transactions.filter(tx => tx.status === "pending" && !tx.unsent).map(tx => tx.signature).join(":") || "";
}

/** The confirm route answered for this exact signature with a known status, and "success" only when the chain agrees. */
export function validConfirmation(tx: CleanupBatchTransaction, result: CleanupBatchConfirmation): boolean {
  return !(result.signature !== tx.signature || !["pending", "success", "failed", "expired", "manual-review"].includes(result.status) ||
    result.chainStatus !== undefined && !["pending", "success", "failed", "expired", "unknown"].includes(result.chainStatus) ||
    result.status === "success" && result.chainStatus !== "success");
}

/** The attempt with each confirmed transaction replaced by its fresh result (matched by signature). */
export function withConfirmations(attempt: CleanupBatchAttempt, results: CleanupBatchTransaction[]): CleanupBatchAttempt {
  return { ...attempt, transactions: attempt.transactions.map(tx => results.find(result => result.signature === tx.signature) || tx) };
}

/** A transaction that was not "success" in `previous` is "success" in `next`. */
export function newlySucceeded(previous: CleanupBatchAttempt, next: CleanupBatchAttempt): boolean {
  return next.transactions.some(tx => tx.status === "success" && previous.transactions.find(old => old.signature === tx.signature)?.status !== "success");
}

function progressMessage(stage: CleanupBatchStage | null, needsReview: boolean | undefined, unresolved: boolean, completed: boolean): string {
  return stage === "wallet" ? "Approve the cleanup batch once in your wallet."
    : stage === "preparing" ? "Preparing and simulating all selected accounts…" : stage === "broadcasting" ? "Sending signed cleanup transactions…"
    : stage === "confirming" ? CHECKING_MESSAGE
    : needsReview ? "Some cleanup results need verification. Use Requery cleanup results before continuing."
    : unresolved ? CHECKING_MESSAGE
    : completed ? "All selected harvest accounts cleaned up. Balances and account rent returned to your wallet."
    : "Some cleanup transactions did not complete. Scan again to retry only the remaining accounts.";
}

/** What the Compound screen reads for the visible batch: whether it is unresolved, and its progress row. */
export function cleanupBatchView(visible: CleanupBatchAttempt | null, stage: CleanupBatchStage | null) {
  const progress = visible ? cleanupBatchProgress(visible) : null;
  const unresolved = batchUnresolved(visible);
  const needsReview = visible?.transactions.some(tx => tx.status === "manual-review");
  return { unresolved,
    progress: progress && { ...progress, compoundSignature: undefined as string | undefined, running: stage !== null || unresolved,
      message: progressMessage(stage, needsReview, unresolved, progress.completed === progress.total) } };
}
