"use client";
/**
 * The cleanup batch's React state: the saved attempt of the connected wallet (read from local storage once the
 * wallet settles), whether the record needs verification, the stage and error, and the refs the commands share.
 * Also watches other tabs changing the record.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { cleanupBatchKey, loadCleanupBatch, pruneCleanedReceipts, type CleanupBatchAttempt } from "@/lib/compound-cleanup-batch-attempt";
import { safeLocalStorage } from "@/lib/safe-storage";
import { CLEANUP_RECORDS_NEED_VERIFICATION, CLEANUP_RECORDS_UNREADABLE, CLEANUP_TAB_CHANGED, type CleanupBatchStage } from "./cleanup-batch-model";
import type { CleanupBatchOptions, CleanupBatchSession } from "./cleanup-batch-session";

export function useCleanupBatchState(options: CleanupBatchOptions) {
  const latest = useRef(options); useLayoutEffect(() => { latest.current = options; });
  const [attempt, setAttempt] = useState<CleanupBatchAttempt | null>(null);
  const [invalid, setInvalid] = useState(false);
  const [loaded, setLoaded] = useState<string | null>(null);
  const [stage, setStageState] = useState<CleanupBatchStage | null>(null);
  const [error, setError] = useState("");
  const running = useRef(false), checking = useRef(false), alive = useRef(true);
  const record = useRef<string | null>(null), generation = useRef(0);
  useLayoutEffect(() => { generation.current++; }, [options.wallet, options.identity, options.connection.connected, options.blocked]);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    const wallet = options.wallet;
    const timer = window.setTimeout(() => {
      if (!alive.current || latest.current.wallet !== wallet) return;
      setStageState(null); setError("");
      if (!wallet) { setAttempt(null); setInvalid(false); setLoaded(null); record.current = null; return; }
      try {
        const saved = loadCleanupBatch(safeLocalStorage(), wallet);
        record.current = safeLocalStorage().getItem(cleanupBatchKey(wallet));
        setAttempt(saved.attempt); setInvalid(saved.invalid); setLoaded(wallet);
        if (saved.attempt) latest.current.onReceipts(pruneCleanedReceipts(safeLocalStorage(), saved.attempt));
        if (saved.invalid) setError(CLEANUP_RECORDS_NEED_VERIFICATION);
      } catch { setInvalid(true); setLoaded(wallet); setError(CLEANUP_RECORDS_UNREADABLE); }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [options.wallet]);
  useEffect(() => {
    const timer = window.setTimeout(() => setStageState(null), 0);
    return () => window.clearTimeout(timer);
  }, [options.identity, options.wallet, options.connection.connected]);
  useEffect(() => {
    const wallet = options.wallet;
    if (!wallet) return;
    const changed = (event: StorageEvent) => {
      if (event.key !== null && event.key !== cleanupBatchKey(wallet)) return;
      if (safeLocalStorage().getItem(cleanupBatchKey(wallet)) !== record.current) {
        setInvalid(true); setError(CLEANUP_TAB_CHANGED);
      }
    };
    window.addEventListener("storage", changed);
    return () => window.removeEventListener("storage", changed);
  }, [options.wallet]);
  // Refs and state setters only, so one session serves the hook's lifetime.
  const session = useMemo<CleanupBatchSession>(() => ({ latest, alive, record, setAttempt, setInvalid, setError }), []);
  return { session, attempt, invalid, loaded, stage, setStageState, error, runningRef: running, checkingRef: checking, generationRef: generation };
}
