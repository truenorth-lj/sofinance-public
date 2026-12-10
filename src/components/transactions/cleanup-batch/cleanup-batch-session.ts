/**
 * What the cleanup commands share with the controller hook: the latest options, whether the hook is mounted, the
 * saved record this tab last wrote, and the state setters. Plus the two record updates every path makes the same way.
 */
import type { CompoundReceipt } from "@sofinance/engine/compound-attempt";
import { persistCleanupBatch, pruneCleanedReceipts, type CleanupBatchAttempt } from "@/lib/compound-cleanup-batch-attempt";
import { safeLocalStorage } from "@/lib/safe-storage";
import type { WalletConnection } from "../../wallet-connection";
import { CLEANUP_TAB_CHANGED, newlySucceeded } from "./cleanup-batch-model";

export type CleanupBatchOptions = { wallet?: string; identity: string; connection: WalletConnection; blocked: boolean;
  canStart: () => boolean; onReceipts: (receipts: CompoundReceipt[]) => void; onConfirmed: () => void };

export type CleanupBatchSession = {
  latest: { readonly current: CleanupBatchOptions };
  alive: { readonly current: boolean };
  /** The saved batch record as this tab last read or wrote it; any other value means another tab changed it. */
  record: { current: string | null };
  setAttempt: (attempt: CleanupBatchAttempt | null) => void;
  setInvalid: (invalid: boolean) => void;
  setError: (error: string) => void;
};

/** Another tab changed the saved record: stop and ask for verification. */
export function flagTabChanged(session: CleanupBatchSession) {
  session.setError(CLEANUP_TAB_CHANGED); session.setInvalid(true);
}

/** Save confirmations read back for `next`, release cleaned receipts, and report a new success. */
export function commitConfirmations(session: CleanupBatchSession, previous: CleanupBatchAttempt, next: CleanupBatchAttempt) {
  session.record.current = persistCleanupBatch(safeLocalStorage(), next); session.setAttempt(next);
  session.latest.current.onReceipts(pruneCleanedReceipts(safeLocalStorage(), next));
  if (newlySucceeded(previous, next)) { session.setError(""); session.latest.current.onConfirmed(); }
}
