"use client";
/**
 * The Raydium compound controller's lifetime: the refs its money path reads synchronously, the effects that keep them
 * current, and the wallet's saved session. A selection or wallet change bumps `lifecycle`, so any operation started
 * before it stops publishing.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, type Dispatch } from "react";
import type { AtomicStatus } from "@/lib/attempt-status";
import type { CompoundReceipt } from "@sofinance/engine/compound-attempt";
import type { CompoundChainStatus } from "@sofinance/engine/compound-types";
import type { useWalletConnection } from "../../wallet-connection";
import type { CompoundControllerAction } from "./compound-controller-state";
import { loadWalletCompoundSession, reloadCompoundSession } from "./compound-saved-session";

type WalletConnection = ReturnType<typeof useWalletConnection>;

/** A recovery waiting on its confirmation; aborting the controller stops the wait. */
type RecoveryWait = { signature: string; controller: AbortController };
/** The last settled attempt, which admits recovery and cleanup. */
export type ResolvedCompoundAttempt = { signature: string; status: AtomicStatus; chainStatus?: CompoundChainStatus };
/** After a compound persists, its harvest accounts are cleaned up automatically once it settles, if still selected. */
type AutoCleanup = { wallet: string; signature: string; identity: string };

type SessionInputs = {
  identity: string;
  wallet?: string;
  positionMint?: string;
  externalBlocked: boolean;
  onConfirmed?: () => void;
  connection: WalletConnection;
  dispatch: Dispatch<CompoundControllerAction>;
};

/** Refs, lifecycle effects and the saved session of one compound controller. */
export function useCompoundSession({ identity, wallet, positionMint, externalBlocked, onConfirmed, connection, dispatch }: SessionInputs) {
  const mountedRef = useRef(true);
  const lifecycleRef = useRef(0);
  const operationLifecycleRef = useRef(0);
  const recoveryWait = useRef<RecoveryWait | null>(null);
  const scanRequestRef = useRef(0);
  const scanRunningRef = useRef(false);
  const cleanupRunningRef = useRef(false);
  const autoCleanupRef = useRef<AutoCleanup | null>(null);
  const resolvedAttemptRef = useRef<ResolvedCompoundAttempt | null>(null);
  const runRecoveryRef = useRef<(items: CompoundReceipt[], signature?: string) => Promise<void>>(async () => {});
  const identityRef = useRef(identity);
  const walletRef = useRef(wallet);
  const externalBlockedRef = useRef(externalBlocked);
  const onConfirmedRef = useRef(onConfirmed);
  const connectionRef = useRef(connection);
  const confirmationRequestRef = useRef(0);
  const submittingRef = useRef(false);
  const operationRequestRef = useRef(0);
  const attemptSignatureRef = useRef<string | null>(null);
  const keepSubmitErrorRef = useRef(false);
  // Mirror refs stay on layout effects (not useLatest): submit, recovery, and confirmation
  // read them on the money path, and useLatest would write during render.
  useLayoutEffect(() => {
    if (walletRef.current !== wallet) scanRequestRef.current++;
    if (identityRef.current !== identity) { lifecycleRef.current++; autoCleanupRef.current = null; recoveryWait.current?.controller.abort(); }
    identityRef.current = identity; walletRef.current = wallet;
    externalBlockedRef.current = externalBlocked; onConfirmedRef.current = onConfirmed;
    connectionRef.current = connection;
  }, [identity, wallet, externalBlocked, onConfirmed, connection]);

  // Stops a recovery waiting on its confirmation (the wait itself is owned by compound-submit).
  const stopRecoveryWait = useCallback(() => recoveryWait.current?.controller.abort(), []);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; autoCleanupRef.current = null; stopRecoveryWait(); };
  }, [stopRecoveryWait]);

  useEffect(() => {
    const selectedLifecycle = lifecycleRef.current;
    const timer = window.setTimeout(() => {
      if (lifecycleRef.current === selectedLifecycle && operationLifecycleRef.current !== selectedLifecycle) {
        dispatch({ type: "operation/clear-stage-cleanup" });
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [identity, dispatch]);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      dispatch({ type: "wallet/reset-session" });
      scanRequestRef.current++; resolvedAttemptRef.current = null;
      keepSubmitErrorRef.current = false;
      if (!wallet) {
        attemptSignatureRef.current = null;
        dispatch({ type: "wallet/cleared" });
        return;
      }
      try {
        const saved = loadWalletCompoundSession(wallet, positionMint);
        if (cancelled || walletRef.current !== wallet) return;
        attemptSignatureRef.current = saved.attempt?.signature || null;
        dispatch({ type: "wallet/loaded", wallet, attempt: saved.attempt, receipts: saved.receipts, invalid: saved.invalid });
      } catch {
        if (!cancelled && walletRef.current === wallet) dispatch({ type: "wallet/load-failed", wallet });
      }
    }, 0);
    return () => { cancelled = true; window.clearTimeout(timer); };
    // positionMint is read once when the wallet loads so a later NFT change does not reset confirmation polling.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mint changes must not restart this effect
  }, [wallet]);

  /** Re-reads the saved attempt and receipts another flow (compound all) wrote, so this screen shows them without a reload. */
  const reloadSaved = useCallback(() => {
    const current = walletRef.current;
    if (!current || submittingRef.current || cleanupRunningRef.current) return;
    try {
      const saved = reloadCompoundSession(current, positionMint, attemptSignatureRef.current);
      if (saved.sameAttempt) {
        dispatch({ type: "receipts/set", receipts: saved.receipts });
        return;
      }
      // A new attempt: confirmation polling picks it up and settles it (that is what admits the next cleanup).
      attemptSignatureRef.current = saved.attempt?.signature || null;
      dispatch({ type: "wallet/loaded", wallet: current, attempt: saved.attempt, receipts: saved.receipts, invalid: saved.invalid });
    } catch {
      dispatch({ type: "wallet/load-failed", wallet: current });
    }
  }, [positionMint, dispatch]);

  const refs = {
    mounted: mountedRef,
    lifecycle: lifecycleRef,
    operationLifecycle: operationLifecycleRef,
    recoveryWait,
    scanRequest: scanRequestRef,
    scanRunning: scanRunningRef,
    cleanupRunning: cleanupRunningRef,
    autoCleanup: autoCleanupRef,
    resolvedAttempt: resolvedAttemptRef,
    runRecovery: runRecoveryRef,
    identity: identityRef,
    wallet: walletRef,
    externalBlocked: externalBlockedRef,
    onConfirmed: onConfirmedRef,
    connection: connectionRef,
    confirmationRequest: confirmationRequestRef,
    submitting: submittingRef,
    operationRequest: operationRequestRef,
    attemptSignature: attemptSignatureRef,
    keepSubmitError: keepSubmitErrorRef,
  };
  /** Follow this attempt's confirmation again (manual retry): polling only publishes for the followed signature. */
  const followAttempt = useCallback((signature: string) => { attemptSignatureRef.current = signature; }, []);
  return { refs, reloadSaved, followAttempt };
}

export type CompoundRefs = ReturnType<typeof useCompoundSession>["refs"];
