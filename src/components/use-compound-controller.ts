"use client";
import "@/lib/engine-host";

import { useCallback, useEffect, useLayoutEffect, useReducer, useRef } from "react";
import { useCancelCheckPending } from "@/lib/tx-pipeline";
import { compoundAttemptKey, type CompoundReceipt } from "@sofinance/engine/compound-attempt";
import { useWalletConnection } from "./wallet-connection";
import { usePositionOpLock } from "./unified-positions/position-op-lock";
import { CLEANUP_NOT_READY, useCleanupBatchController, type CleanupBatchOutcome, type CleanupBatchStage } from "./use-cleanup-batch-controller";
import { useCompoundPositionSnapshot } from "./transactions/compound/use-compound-position-snapshot";
import {
  compoundControllerReducer, emptyCompoundScan, initialCompoundControllerState,
  type CompoundSubmitFeedback,
} from "./transactions/compound/compound-controller-state";
import { useCompoundAttempt } from "./transactions/compound/use-compound-attempt";
import { useCompoundConfirmation } from "./transactions/compound/use-compound-confirmation";
import { useCompoundRecovery } from "./transactions/compound/use-compound-recovery";
import { useCleanupScan } from "./transactions/compound/use-cleanup-scan";
import { recoveryMayProceed } from "./transactions/compound/compound-admission";
import { useCompoundSession } from "./transactions/compound/use-compound-session";
import { submitCompound } from "./transactions/compound/compound-submit";
import {
  canCleanupAll, canStartCompound, compoundErrorView, compoundHasFees, compoundHistoryWarning, reusableSourceSignatures, visibleCompoundRecords,
} from "./transactions/compound/compound-view-model";

export type { CompoundConfirmation } from "./transactions/compound/use-compound-attempt";
export type { CompoundSubmitFeedback };
export { COMPOUND_STATE_RPC_RETRY_DELAYS_MS } from "./transactions/compound/use-compound-position-snapshot";

type Options = { wallet?: string; positionMint?: string; externalBlocked: boolean; onConfirmed?: () => void };

/**
 * The Raydium CLMM compound of one selected position, plus recovery and cleanup of its saved harvest accounts.
 * Composes: the reducer (compound-controller-state), the lifetime refs and saved session (use-compound-session), the
 * position read, confirmation, recovery, scan and cleanup-batch hooks, the submit flow (compound-submit) and the pure
 * view model (compound-view-model).
 */
export function useCompoundController({ wallet, positionMint, externalBlocked, onConfirmed }: Options) {
  const connection = useWalletConnection();
  const [controller, dispatch] = useReducer(compoundControllerReducer, initialCompoundControllerState);
  const {
    preview, attempt, attemptStatus, chainStatus, confirmationSlow, confirmation, receipts, loadedWallet,
    storageInvalid, importing, scan, cleanup, error: errorState, stage, feedback,
  } = controller;
  const setError = useCallback((message: string, identity: string | null = null, signature: string | null = null, receiptSignature: string | null = null) =>
    dispatch({ type: "error/set", error: { message, identity, signature, receiptSignature } }), []);
  const clearError = useCallback((identity: string, signature: string | null = null) =>
    dispatch({ type: "error/clear", identity, signature }), []);
  const updateFeedback = useCallback((signature: string, next: Omit<CompoundSubmitFeedback, "signature">) =>
    dispatch({ type: "feedback/update", signature, next }), []);
  const identity = `${wallet || ""}:${positionMint || ""}`;
  const { refs, reloadSaved, followAttempt } = useCompoundSession({ identity, wallet, positionMint, externalBlocked, onConfirmed, connection, dispatch });
  const { mounted, lifecycle, submitting, cleanupRunning, resolvedAttempt, keepSubmitError, onConfirmed: onConfirmedRef } = refs;

  const isSnapshotCurrent = useCallback((requestedIdentity: string) =>
    mounted.current && refs.identity.current === requestedIdentity, [mounted, refs.identity]);
  const onReadSuccess = useCallback((requestedIdentity: string) => {
    if (!keepSubmitError.current) clearError(requestedIdentity);
  }, [clearError, keepSubmitError]);
  const onReadError = useCallback((requestedIdentity: string, message: string) => {
    // Read failures must not replace a prepare/broadcast error, including after expired confirmation.
    if (!keepSubmitError.current) setError(message, requestedIdentity);
  }, [setError, keepSubmitError]);
  const { state, loading, refresh: refreshState, adopt: adoptState, invalidate: invalidateState, clear: clearState } =
    useCompoundPositionSnapshot({ wallet, positionMint, isCurrent: isSnapshotCurrent, onReadSuccess, onReadError });
  // Confirmation polling reads the latest readers through refs, so selecting a position does not restart the poll.
  const refreshStateRef = useRef(refreshState);
  const adoptStateRef = useRef(adoptState);
  useLayoutEffect(() => { refreshStateRef.current = refreshState; adoptStateRef.current = adoptState; });
  useEffect(() => {
    invalidateState();
    const timer = window.setTimeout(() => { clearState(); dispatch({ type: "preview/set", preview: null }); void refreshState(); }, 0);
    return () => window.clearTimeout(timer);
  }, [refreshState, invalidateState, clearState]);

  const onBatchReceipts = useCallback((next: CompoundReceipt[]) => dispatch({ type: "receipts/set", receipts: next }), []);
  const { onObservation, onReceipts, onTerminal, onReadFailure, onSlow, transactionUnresolved } = useCompoundConfirmation({
    wallet, attempt, attemptStatus, chainStatus, dispatch, identityRef: refs.identity, resolvedAttemptRef: resolvedAttempt,
    keepSubmitErrorRef: keepSubmitError, adoptStateRef, refreshStateRef, onConfirmedRef,
  });
  const reconcile = useCompoundAttempt({
    wallet, attempt, unresolved: transactionUnresolved,
    ownership: { mounted, wallet: refs.wallet, signature: refs.attemptSignature, request: refs.confirmationRequest, recoveryWait: refs.recoveryWait, keepSubmitError },
    onObservation, onReceipts, onTerminal, onReadFailure, onSlow,
  });

  const { visibleState, visiblePreview, visibleAttempt, historyAttempt } = visibleCompoundRecords({ state, preview, attempt, wallet, positionMint });

  const batchCleanup = useCleanupBatchController({ wallet, identity, connection, blocked: externalBlocked || stage !== null || !!cleanup?.running,
    canStart: () => !storageInvalid && !submitting.current && (!attempt || resolvedAttempt.current?.signature === attempt.signature && recoveryMayProceed(resolvedAttempt.current)),
    onReceipts: onBatchReceipts, onConfirmed: () => { void refreshState(); onConfirmedRef.current?.(); } });
  // Compound all (SD-20) shares this controller's cleanup batch, admission and records with the selected position.
  const cleanupAdmission = useRef<() => boolean>(() => false);
  useLayoutEffect(() => {
    cleanupAdmission.current = () => !!wallet && loadedWallet === wallet && batchCleanup.loaded && !batchCleanup.unresolved && !batchCleanup.invalid &&
      !storageInvalid && !submitting.current && !cleanupRunning.current &&
      (!attempt || resolvedAttempt.current?.signature === attempt.signature && recoveryMayProceed(resolvedAttempt.current));
  });
  const busy = stage !== null || !!cleanup?.running || batchCleanup.busy;
  const walletBlocked = busy;
  const receiptReviewRequired = chainStatus === "success" && attemptStatus !== "success";
  const priorReceipts = loadedWallet === wallet ? receipts.filter((receipt) => receipt.positionMint === positionMint) : [];
  const sourceSignatures = reusableSourceSignatures(priorReceipts, attemptStatus, visibleAttempt);
  const hasFees = compoundHasFees(visibleState, sourceSignatures);
  // A cancelled compound of this position is still being checked on-chain: no second one yet.
  const cancelPending = useCancelCheckPending("compound", positionMint ?? undefined);
  const positionOpKey = positionMint ? `raydium-clmm:${positionMint}` : "";
  const positionOp = usePositionOpLock(positionOpKey);
  const thisPositionUnresolved = !!visibleAttempt && transactionUnresolved;
  const canCompound = canStartCompound({ wallet, positionMint, connected: connection.connected, cancelPending,
    eligible: !!visibleState?.eligible, hasFees, externalBlocked, walletBlocked, batchUnresolved: batchCleanup.unresolved,
    batchInvalid: batchCleanup.invalid, positionOpBusy: positionOp.busy, positionOpCancelPending: positionOp.cancelPending, thisPositionUnresolved });

  const submit = (receipt?: CompoundReceipt, batch = false) => submitCompound({ wallet, positionMint, identity, connected: connection.connected,
    walletBlocked, canCompound, sourceSignatures, attempt, receipts, refs, dispatch, setError, updateFeedback, reconcile }, receipt, batch);

  const { recover } = useCompoundRecovery({
    wallet, identity, visibleAttempt, attemptStatus, chainStatus, stage, receipts, externalBlocked,
    submit, dispatch, mounted, lifecycle, walletRef: refs.wallet, identityRef: refs.identity, connectionRef: refs.connection,
    externalBlockedRef: refs.externalBlocked, cleanupRunningRef: cleanupRunning, submitting, autoCleanup: refs.autoCleanup,
    runRecoveryRef: refs.runRecovery, operationLifecycleRef: refs.operationLifecycle,
  });
  const { scanWallet, importReceipt, canImport } = useCleanupScan({
    wallet, identity, busy, importing, scan, dispatch, mounted, walletRef: refs.wallet, scanRequest: refs.scanRequest,
    scanRunning: refs.scanRunning, submitting, operationRequest: refs.operationRequest,
  });

  const retryReconcile = () => {
    if (busy) return;
    void batchCleanup.reconcile();
    if (!visibleAttempt) return;
    followAttempt(visibleAttempt.signature);
    void reconcile(visibleAttempt);
  };
  const errors = compoundErrorView({ errorState, identity, wallet, visibleAttempt, historyAttempt, batchError: batchCleanup.error });
  return { wallet, positionMint, state: visibleState, preview: visiblePreview, attempt: visibleAttempt, attemptStatus,
    confirmation: visibleAttempt && confirmation?.signature === visibleAttempt.signature ? confirmation : null,
    receipts: loadedWallet === wallet ? receipts : [],
    error: errors.error,
    recoveryError: errors.recoveryError,
    attemptError: errors.attemptError,
    historyAttempt,
    historyAttemptError: errors.historyAttemptError,
    loading, busy, stage: stage || batchCleanup.stage, walletBlocked, externalBlocked,
    historyWarning: compoundHistoryWarning({ storageInvalid, thisPositionUnresolved, receiptReviewRequired }),
    receiptReviewRequired, confirmationSlow: confirmationSlow && thisPositionUnresolved,
    canCompound, cancelPending, hasFees, priorReceipts, importing, canImport, importReceipt,
    scan: loadedWallet === wallet ? scan : emptyCompoundScan, scanWallet, cleanup: (loadedWallet === wallet ? cleanup : null) || batchCleanup.progress,
    cleanupBatch: batchCleanup.attempt,
    reloadSaved, cleanupAdmission: () => cleanupAdmission.current(),
    startCleanupBatch: async (items: CompoundReceipt[], onStage?: (stage: CleanupBatchStage) => void): Promise<CleanupBatchOutcome> => {
      if (cleanupRunning.current || submitting.current) return { status: "refused", error: CLEANUP_NOT_READY };
      dispatch({ type: "cleanup/set", cleanup: null });
      return batchCleanup.start(items, { onStage });
    },
    cleanupAll: async () => {
      if (cleanupRunning.current || submitting.current || busy) return;
      dispatch({ type: "cleanup/set", cleanup: null });
      await batchCleanup.start(receipts);
    },
    canCleanup: canCleanupAll({ wallet, connected: connection.connected, loaded: loadedWallet === wallet, busy, externalBlocked, storageInvalid,
      batchLoaded: batchCleanup.loaded, batchUnresolved: batchCleanup.unresolved, batchInvalid: batchCleanup.invalid, visibleAttempt,
      attemptStatus, chainStatus, receiptCount: receipts.length }),
    ready: !!wallet && connection.connected && !walletBlocked && !externalBlocked && !batchCleanup.unresolved && !batchCleanup.invalid,
    refreshState, compound: () => { void submit(); },
    feedback,
    feedbackSlow: confirmationSlow,
    dismissFeedback: () => {
      const done = feedback?.phase === "success";
      dispatch({ type: "feedback/set", feedback: null });
      // OK on success re-reads the position so the remaining Harvest shows without a page reload.
      if (done) { void refreshState(); onConfirmedRef.current?.(); }
    }, recover, retryReconcile,
    storageKey: wallet && positionMint ? compoundAttemptKey(wallet, positionMint) : null };
}

export type CompoundController = ReturnType<typeof useCompoundController>;
