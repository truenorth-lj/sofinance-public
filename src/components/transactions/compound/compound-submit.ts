/**
 * One Raydium compound, or one recovery of saved harvest accounts: prepare on the server, verify the answer still belongs
 * to the selected wallet and position, sign and send, persist the attempt, then confirm. A recovery waits for its own
 * confirmation (and re-sends a relayed transaction Solana has not seen); a compound hands confirmation to polling.
 *
 * Plain async code over the controller's refs; it never reads React state after it starts.
 */
import { safeLocalStorage } from "@/lib/safe-storage";
import { TxNotSentError } from "@/lib/tx-pipeline";
import { ApiRequestError, INSUFFICIENT_SOL_CODE, resolveCompoundBroadcastFailure } from "@/lib/public-error";
import { abandonUnsentCompoundAttempt, compoundAttemptKey, loadCompoundAttempt, persistCompoundAttempt,
  type CompoundAttempt, type CompoundPrepared, type CompoundReceipt, type RecoveryPrepared } from "@sofinance/engine/compound-attempt";
import type { CompoundSummary } from "@sofinance/engine/compound-types";
import { cleanupBatchKey } from "@/lib/compound-cleanup-batch-attempt";
import { createRebroadcaster, isAlreadyProcessedSendError } from "@/lib/cleanup-rebroadcast";
import { beginPositionOp } from "../../unified-positions/position-op-lock";
import { abortableDelay } from "../tx-flow/abortable-delay";
import { recoveryMayProceed } from "./compound-admission";
import { apiErrorCode } from "./compound-client";
import type { CompoundControllerAction, CompoundSubmitFeedback } from "./compound-controller-state";
import { cleanupBatchUnsettled, closedAccountsMatch, forgetClosedHarvestAccounts, savedCompoundReceipts } from "./compound-saved-session";
import { acceptRaydiumPrepared, requestRaydiumPrepare, sendRaydiumPrepared, type RaydiumPrepareResponse, type RaydiumSendTarget } from "./raydium-compound-send";
import type { useCompoundAttempt } from "./use-compound-attempt";
import type { CompoundRefs, ResolvedCompoundAttempt } from "./use-compound-session";

export type CompoundSubmitOutcome = "success" | "stopped";

const CLEANUP_RENT_HINT = "Tip: \u201cClean up all balances\u201d below returns SOL rent held by earlier harvest accounts.";
const recoveryConfirmationMs = 90_000;

/** What one render of the controller hands a submit: its values at that render, and its live refs. */
type CompoundSubmitContext = {
  wallet?: string;
  positionMint?: string;
  identity: string;
  connected: boolean;
  walletBlocked: boolean;
  canCompound: boolean;
  sourceSignatures: string[];
  attempt: CompoundAttempt | null;
  receipts: CompoundReceipt[];
  refs: CompoundRefs;
  dispatch: (action: CompoundControllerAction) => void;
  setError: (message: string, identity?: string | null, signature?: string | null, receiptSignature?: string | null) => void;
  updateFeedback: (signature: string, next: Omit<CompoundSubmitFeedback, "signature">) => void;
  reconcile: ReturnType<typeof useCompoundAttempt>;
};

/** A saved attempt for the position is unreadable, or is not the settled one that admits a recovery. */
function savedAttemptBlocksRecovery(saved: { invalid: boolean; attempt: CompoundAttempt | null }, resolved: ResolvedCompoundAttempt | null) {
  return saved.invalid || !!saved.attempt && (resolved?.signature !== saved.attempt.signature || !recoveryMayProceed(resolved));
}

export async function submitCompound(ctx: CompoundSubmitContext, receipt?: CompoundReceipt, batch = false): Promise<CompoundSubmitOutcome> {
  const { wallet, positionMint, identity, refs, dispatch, setError, updateFeedback, reconcile } = ctx;
  if (refs.cleanupRunning.current && !batch) return "stopped";
  if (wallet && cleanupBatchUnsettled(wallet)) return "stopped";
  if (!wallet || (!receipt && !positionMint) || !ctx.connected || refs.submitting.current || refs.externalBlocked.current || (ctx.walletBlocked && !batch) ||
    (!receipt && !ctx.canCompound) || (receipt && receipt.wallet !== wallet)) return "stopped";
  const cleanupBatchRecord = safeLocalStorage().getItem(cleanupBatchKey(wallet));
  const recoveryAttemptRecord = receipt ? safeLocalStorage().getItem(compoundAttemptKey(wallet, receipt.positionMint)) : null;
  if (receipt && savedAttemptBlocksRecovery(loadCompoundAttempt(safeLocalStorage(), wallet, receipt.positionMint), refs.resolvedAttempt.current)) {
    dispatch({ type: "cleanup/patch", updater: (previous) => ({ completed: previous?.completed ?? 0, total: previous?.total ?? 1, running: false,
      message: "Cleanup paused. Verify the previous transaction before continuing.", compoundSignature: previous?.compoundSignature }) });
    return "stopped";
  }
  const verifyRecoveryAttempt = () => {
    if (safeLocalStorage().getItem(cleanupBatchKey(wallet)) !== cleanupBatchRecord) throw new Error("Cleanup transaction changed in another tab. Reload and verify the saved transaction before continuing.");
    if (!receipt) return;
    const saved = loadCompoundAttempt(safeLocalStorage(), wallet, receipt.positionMint);
    if (safeLocalStorage().getItem(compoundAttemptKey(wallet, receipt.positionMint)) !== recoveryAttemptRecord ||
      savedAttemptBlocksRecovery(saved, refs.resolvedAttempt.current)) {
      throw new Error("Cleanup paused because another tab changed the transaction record. Reload and verify the other tab's transaction before continuing.");
    }
  };
  const submittedMint = receipt?.positionMint || positionMint!;
  const unlockPosition = beginPositionOp(`raydium-clmm:${submittedMint}`);
  if (!unlockPosition) return "stopped";
  refs.submitting.current = true; refs.operationLifecycle.current = refs.lifecycle.current; refs.operationRequest.current++;
  refs.confirmationRequest.current++; refs.attemptSignature.current = null;
  const submittedLifecycle = refs.lifecycle.current;
  const submittedWallet = wallet;
  const submittedIdentity = identity;
  const current = () => refs.mounted.current && refs.lifecycle.current === submittedLifecycle && refs.identity.current === submittedIdentity &&
    refs.wallet.current === submittedWallet && refs.connection.current.address === submittedWallet && refs.connection.current.connected;
  dispatch({ type: "submit/prepare" });
  refs.keepSubmitError.current = false;
  let persisted = false;
  let next: CompoundAttempt | undefined;
  try {
    const target: RaydiumSendTarget = receipt
      ? { kind: "recovery", wallet: submittedWallet, receipt }
      : { kind: "compound", wallet: submittedWallet, positionMint: submittedMint, sourceSignatures: ctx.sourceSignatures };
    const acceptPrepared = (prepared: CompoundPrepared | RecoveryPrepared) => {
      if (!current() || refs.externalBlocked.current) throw new Error("Wallet or position changed; transaction not yet signed");
      verifyRecoveryAttempt();
      return acceptRaydiumPrepared(target, prepared);
    };
    // The server found this recovery's harvest accounts already closed: forget them, nothing to sign.
    const acceptClosed = (response: RaydiumPrepareResponse) => {
      if (!("alreadyClosed" in response)) return false;
      verifyRecoveryAttempt();
      if (!receipt || response.alreadyClosed !== true || response.wallet !== submittedWallet || !current() ||
        !closedAccountsMatch(response.accounts, receipt)) {
        throw new Error("Closed account verification does not match the selected harvest accounts");
      }
      dispatch({ type: "receipts/set", receipts: forgetClosedHarvestAccounts(submittedWallet, receipt, response.accounts) });
      return true;
    };
    const response = await requestRaydiumPrepare(target);
    if (acceptClosed(response)) return "success";
    const loaded = acceptPrepared(response as CompoundPrepared | RecoveryPrepared);
    if (!receipt) dispatch({ type: "preview/set", preview: loaded.summary as CompoundSummary });
    if (safeLocalStorage().getItem(cleanupBatchKey(wallet)) !== cleanupBatchRecord) throw new Error("Cleanup transaction changed in another tab; verify original signatures before continuing.");
    verifyRecoveryAttempt();
    dispatch({ type: "stage/set", stage: "wallet" });
    let resendRelayed: (() => Promise<string>) | undefined;
    const rebroadcaster = createRebroadcaster();
    const created = await sendRaydiumPrepared(target, loaded, {
      storage: safeLocalStorage(),
      signer: { signTransaction: refs.connection.current.signTransaction, signAndSendTransaction: refs.connection.current.signAndSendTransaction },
      ...(receipt ? { onRelayed: (resend) => { resendRelayed = resend; } } : {}),
      onStage: (pipelineStage) => { if (pipelineStage === "checking" && current()) dispatch({ type: "stage/set", stage: "checking" }); },
      isCurrent: () => current() && !refs.externalBlocked.current && (() => {
        try { verifyRecoveryAttempt(); } catch (error) {
          throw new TxNotSentError(error instanceof Error ? error.message : "Transaction record changed, so nothing was sent.");
        }
        if (safeLocalStorage().getItem(cleanupBatchKey(submittedWallet)) !== cleanupBatchRecord) {
          throw new TxNotSentError("Cleanup transaction changed in another tab, so nothing was sent. Verify the original signatures before continuing.");
        }
        return true;
      })(),
    });
    next = created;
    persistCompoundAttempt(safeLocalStorage(), created);
    refs.resolvedAttempt.current = null;
    if (!receipt) refs.autoCleanup.current = { wallet: submittedWallet, signature: created.signature, identity: submittedIdentity };
    persisted = true;
    refs.confirmationRequest.current++;
    refs.attemptSignature.current = created.signature;
    dispatch({
      type: "submit/persisted", attempt: created,
      receipts: savedCompoundReceipts(submittedWallet),
      ...(!receipt ? { feedback: { phase: "confirming" as const, signature: created.signature, message: "" } } : {}),
    });
    if (receipt) {
      const waiting = { signature: created.signature, controller: new AbortController() };
      refs.recoveryWait.current = waiting;
      if (resendRelayed) rebroadcaster.markSent(created.signature);
      return await waitForRecoveryConfirmation({ created, waiting, current, reconcile, resendRelayed, rebroadcaster });
    }
    void reconcile(created);
    return "stopped";
  } catch (caught) {
    if (refs.mounted.current && refs.lifecycle.current === submittedLifecycle && refs.wallet.current === submittedWallet) {
      const message = caught instanceof Error ? caught.message : "Transaction not confirmed, verify signature first";
      const sent = caught instanceof ApiRequestError ? caught.sent : undefined;
      const outcome = resolveCompoundBroadcastFailure({ persisted, sent, message });
      if (outcome.abandon && next) {
        refs.confirmationRequest.current++;
        refs.attemptSignature.current = null;
        abandonUnsentCompoundAttempt(safeLocalStorage(), next);
        dispatch({ type: "submit/abandoned", receipts: savedCompoundReceipts(submittedWallet) });
        refs.keepSubmitError.current = true;
        setError(outcome.error, `${submittedWallet}:${submittedMint}`, next.signature, receipt?.sourceSignature ?? null);
        if (!receipt) updateFeedback(next.signature, { phase: "failed", message: outcome.error });
      } else if (outcome.keepPending) {
        refs.keepSubmitError.current = false;
        setError("");
        if (!receipt && next) updateFeedback(next.signature, { phase: "confirming", message: "" });
      } else {
        refs.keepSubmitError.current = true;
        const hint = !receipt && apiErrorCode(caught) === INSUFFICIENT_SOL_CODE && ctx.receipts.length > 0 ? ` ${CLEANUP_RENT_HINT}` : "";
        setError(`${outcome.error}${hint}`, `${submittedWallet}:${submittedMint}`, next?.signature ?? null, receipt?.sourceSignature ?? null);
        if (!receipt && next) updateFeedback(next.signature, { phase: "failed", message: outcome.error });
      }
    }
  } finally {
    unlockPosition();
    if (refs.recoveryWait.current?.signature === next?.signature) refs.recoveryWait.current = null;
    refs.submitting.current = false;
    if (!persisted && refs.wallet.current === submittedWallet && refs.attemptSignature.current === null) {
      refs.attemptSignature.current = ctx.attempt?.signature ?? null;
    }
    if (refs.mounted.current && refs.lifecycle.current === submittedLifecycle) dispatch({ type: "stage/set", stage: null });
  }
  return "stopped";
}

/**
 * Polls a sent recovery every 4 s until it settles, the selection changes, or 90 s pass. A sign-only wallet's transaction
 * (we relayed it) is sent again, same signed bytes, while Solana has not seen it and the prepared window is open.
 */
async function waitForRecoveryConfirmation({ created, waiting, current, reconcile, resendRelayed, rebroadcaster }: {
  created: CompoundAttempt;
  waiting: { controller: AbortController };
  current: () => boolean;
  reconcile: CompoundSubmitContext["reconcile"];
  resendRelayed: (() => Promise<string>) | undefined;
  rebroadcaster: ReturnType<typeof createRebroadcaster>;
}): Promise<CompoundSubmitOutcome> {
  const timeout = window.setTimeout(() => waiting.controller.abort(), recoveryConfirmationMs);
  let stop!: () => void;
  const aborted = new Promise<null>(resolve => {
    stop = () => resolve(null);
    waiting.controller.signal.addEventListener("abort", stop, { once: true });
    if (waiting.controller.signal.aborted) stop();
  });
  try {
    while (current() && !waiting.controller.signal.aborted) {
      const checked = await Promise.race([reconcile(created, waiting.controller.signal), aborted]);
      if (!current()) return "stopped";
      if (!checked) { await abortableDelay(4_000, waiting.controller.signal); continue; }
      if (checked.status === "success" && (checked.chainStatus === undefined || checked.chainStatus === "success")) return "success";
      if (checked.status !== "pending") return "stopped";
      // Sign-only wallet: we relayed once. Send the same signed bytes again while confirm is still pending
      // and the prepared window is open. A wallet that signs AND sends already rebroadcasts itself.
      if (resendRelayed) {
        // Only when confirm says Solana has not seen the signature. A seen (not-yet-finalized) tx is not resent.
        void rebroadcaster.tick({
          signature: created.signature, onChain: checked.onChain, expiresAt: created.summary.expiresAt,
          send: async () => {
            try { await resendRelayed(); }
            catch (error) { if (!isAlreadyProcessedSendError(error)) throw error; }
          },
        });
      }
      await abortableDelay(4_000, waiting.controller.signal);
    }
    return "stopped";
  } finally {
    window.clearTimeout(timeout);
    waiting.controller.signal.removeEventListener("abort", stop);
  }
}
