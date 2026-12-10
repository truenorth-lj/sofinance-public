"use client";
/**
 * Background confirmation of the saved batch: polls the confirm route every 4 s (and on focus / tab visibility)
 * while sent transactions are pending, and on request (`includeReview`) re-queries manual-review ones as well.
 */
import { useCallback, useEffect, useRef } from "react";
import { batchUnresolved, cleanupBatchKey, loadCleanupBatch } from "@/lib/compound-cleanup-batch-attempt";
import { safeLocalStorage } from "@/lib/safe-storage";
import { confirmCleanupTransaction } from "./cleanup-batch-client";
import { confirmableTransactions, pendingPollKey, withConfirmations } from "./cleanup-batch-model";
import { commitConfirmations, flagTabChanged, type CleanupBatchOptions } from "./cleanup-batch-session";
import type { useCleanupBatchState } from "./use-cleanup-batch-state";

type CleanupBatchState = ReturnType<typeof useCleanupBatchState>;

export function useCleanupBatchReconcile(options: CleanupBatchOptions, state: CleanupBatchState) {
  const { session, runningRef, checkingRef, loaded, invalid, attempt } = state;
  const lastPollRef = useRef({ signatures: "", at: 0 });
  const reconcile = useCallback(async (includeReview = false) => {
    const { latest, alive, record } = session;
    const currentOptions = latest.current, wallet = currentOptions.wallet;
    if (!wallet || checkingRef.current || runningRef.current || !alive.current) return;
    checkingRef.current = true;
    try {
      const snapshot = safeLocalStorage().getItem(cleanupBatchKey(wallet));
      if (snapshot !== record.current) { flagTabChanged(session); return; }
      const saved = loadCleanupBatch(safeLocalStorage(), wallet);
      if (saved.invalid || !saved.attempt) return;
      const pending = confirmableTransactions(saved.attempt, includeReview);
      if (!pending.length) return;
      const signatures = pending.map(tx => tx.signature).join(":");
      if (!includeReview && lastPollRef.current.signatures === signatures && Date.now() - lastPollRef.current.at < 4_000) return;
      lastPollRef.current = { signatures, at: Date.now() };
      const results = await Promise.all(pending.map(async tx => {
        try {
          const result = await confirmCleanupTransaction(wallet, tx);
          return { ...tx, status: result.status, chainStatus: result.chainStatus };
        } catch { return tx; } // A transport timeout is uncertainty. Keep the exact signature and poll again.
      }));
      if (!alive.current || latest.current.wallet !== wallet) return;
      if (safeLocalStorage().getItem(cleanupBatchKey(wallet)) !== snapshot) { flagTabChanged(session); return; }
      const next = withConfirmations(saved.attempt, results);
      if (JSON.stringify(next) === snapshot) return;
      commitConfirmations(session, saved.attempt, next);
      if (!batchUnresolved(next)) session.setError("");
    } catch (caught) { if (session.alive.current && session.latest.current.wallet === wallet) session.setError(caught instanceof Error ? caught.message : "Cleanup verification will retry"); }
    finally { checkingRef.current = false; }
  }, [session, checkingRef, runningRef]);
  const pendingSignatures = pendingPollKey(attempt);
  useEffect(() => {
    if (!options.wallet || loaded !== options.wallet || !pendingSignatures || invalid) return;
    const run = () => { void reconcile(); };
    const initial = window.setTimeout(run, 0), timer = window.setInterval(run, 4_000);
    window.addEventListener("focus", run); document.addEventListener("visibilitychange", run);
    return () => { window.clearTimeout(initial); window.clearInterval(timer); window.removeEventListener("focus", run); document.removeEventListener("visibilitychange", run); };
  }, [options.wallet, loaded, pendingSignatures, invalid, reconcile]);
  return reconcile;
}
