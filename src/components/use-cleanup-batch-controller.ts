"use client";
/**
 * The compound-cleanup batch controller: composes the batch state, its background confirmation and the batch
 * command, and exposes the same result as before to the Compound screen and compound all.
 *
 * Modules (in `transactions/cleanup-batch/`): the pure view model and copy, the cleanup route client, the
 * prepared/signed checks, the shared session, the confirm loop, the run command, and the two hooks.
 */
import type { CompoundReceipt } from "@sofinance/engine/compound-attempt";
import type { CleanupBatchOutcome } from "@/lib/cleanup-outcome";
import { cleanupBatchView } from "./transactions/cleanup-batch/cleanup-batch-model";
import type { CleanupBatchOptions } from "./transactions/cleanup-batch/cleanup-batch-session";
import { runCleanupBatch, type CleanupBatchHooks } from "./transactions/cleanup-batch/run-cleanup-batch";
import { useCleanupBatchReconcile } from "./transactions/cleanup-batch/use-cleanup-batch-reconcile";
import { useCleanupBatchState } from "./transactions/cleanup-batch/use-cleanup-batch-state";

/** `refused`: nothing was prepared (another operation, an unsettled earlier transaction, or unreadable records). */
export type { CleanupBatchOutcome };
export { CLEANUP_NOT_READY, type CleanupBatchStage } from "./transactions/cleanup-batch/cleanup-batch-model";

export function useCleanupBatchController(options: CleanupBatchOptions) {
  const state = useCleanupBatchState(options);
  const reconcile = useCleanupBatchReconcile(options, state);
  const { session, attempt, invalid, loaded, stage, error } = state;
  const start = (receipts: CompoundReceipt[], hooks: CleanupBatchHooks = {}): Promise<CleanupBatchOutcome> => runCleanupBatch({
    ...session, loaded, invalid, attempt, running: state.runningRef, checking: state.checkingRef, generation: state.generationRef,
    setStageState: state.setStageState, reconcile: () => reconcile(),
  }, receipts, hooks);
  const visible = loaded === options.wallet ? attempt : null;
  const { unresolved, progress } = cleanupBatchView(visible, stage);
  return { start, reconcile: () => reconcile(true), attempt: visible, invalid, loaded: loaded === options.wallet, stage, busy: stage !== null, unresolved, error, progress };
}
