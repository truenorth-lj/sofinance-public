/**
 * What the Raydium compound controller shows, derived from its state: which records belong to the selected wallet and
 * position, whether a compound may start, the history warning and which error goes where. Pure: no React, no I/O.
 */
import type { AtomicStatus } from "@/lib/attempt-status";
import type { CompoundAttempt, CompoundReceipt } from "@sofinance/engine/compound-attempt";
import type { CompoundChainStatus, CompoundPositionState, CompoundSummary } from "@sofinance/engine/compound-types";
import { recoveryMayProceed } from "./compound-admission";
import type { CompoundErrorState } from "./compound-controller-state";

/** The position read, preview and attempts that belong to this wallet and position; another position's attempt is history. */
export function visibleCompoundRecords({ state, preview, attempt, wallet, positionMint }: {
  state: CompoundPositionState | null;
  preview: CompoundSummary | null;
  attempt: CompoundAttempt | null;
  wallet?: string;
  positionMint?: string;
}) {
  const visibleState = state && state.wallet === wallet && state.positionMint === positionMint ? state : null;
  const visiblePreview = preview && preview.state.wallet === wallet && preview.positionMint === positionMint ? preview : null;
  const walletAttempt = attempt && attempt.wallet === wallet ? attempt : null;
  const visibleAttempt = walletAttempt && (!positionMint || walletAttempt.positionMint === positionMint) ? walletAttempt : null;
  const historyAttempt = walletAttempt && walletAttempt !== visibleAttempt ? walletAttempt : null;
  return { visibleState, visiblePreview, visibleAttempt, historyAttempt };
}

/**
 * Harvest accounts a new compound may reuse. Only the currently verified successful receipt is reused automatically;
 * older or unresolved accounts remain available through explicit recovery.
 */
export function reusableSourceSignatures(priorReceipts: readonly CompoundReceipt[], attemptStatus: AtomicStatus | null,
  visibleAttempt: CompoundAttempt | null): string[] {
  return [...new Set(priorReceipts.filter((receipt) =>
    attemptStatus === "success" && receipt.sourceSignature === visibleAttempt?.signature)
    .map((receipt) => receipt.sourceSignature))];
}

/** There is something to compound: unclaimed fees or rewards, or reusable harvested balances. */
export function compoundHasFees(visibleState: CompoundPositionState | null, sourceSignatures: readonly string[]): boolean {
  return (visibleState ? BigInt(visibleState.fees.a) > 0n || BigInt(visibleState.fees.b) > 0n ||
    visibleState.rewards.some((reward) => BigInt(reward.estimatedAmount) > 0n) : false) || sourceSignatures.length > 0;
}

/** Every gate a new compound of the selected position must pass. */
export function canStartCompound(gates: {
  wallet?: string; positionMint?: string; connected: boolean; cancelPending: boolean; eligible: boolean; hasFees: boolean;
  externalBlocked: boolean; walletBlocked: boolean; batchUnresolved: boolean; batchInvalid: boolean;
  positionOpBusy: boolean; positionOpCancelPending: boolean; thisPositionUnresolved: boolean;
}): boolean {
  const { wallet, positionMint, connected, cancelPending, eligible, hasFees, externalBlocked, walletBlocked, batchUnresolved,
    batchInvalid, positionOpBusy, positionOpCancelPending, thisPositionUnresolved } = gates;
  return !!wallet && !!positionMint && connected && !cancelPending &&
    eligible && hasFees && !externalBlocked && !walletBlocked && !batchUnresolved && !batchInvalid &&
    !positionOpBusy && !positionOpCancelPending && !thisPositionUnresolved;
}

/** The cleanup batch for all saved harvest accounts may start. */
export function canCleanupAll(gates: {
  wallet?: string; connected: boolean; loaded: boolean; busy: boolean; externalBlocked: boolean; storageInvalid: boolean;
  batchLoaded: boolean; batchUnresolved: boolean; batchInvalid: boolean; visibleAttempt: CompoundAttempt | null;
  attemptStatus: AtomicStatus | null; chainStatus: CompoundChainStatus | null; receiptCount: number;
}): boolean {
  const { wallet, connected, loaded, busy, externalBlocked, storageInvalid, batchLoaded, batchUnresolved, batchInvalid,
    visibleAttempt, attemptStatus, chainStatus, receiptCount } = gates;
  return !!wallet && connected && loaded && !busy && !externalBlocked && !storageInvalid && batchLoaded && !batchUnresolved && !batchInvalid &&
    (!visibleAttempt || recoveryMayProceed({ status: attemptStatus ?? "pending", chainStatus: chainStatus ?? undefined })) && receiptCount > 0;
}

/** The warning above compound history, most serious first. */
export function compoundHistoryWarning({ storageInvalid, thisPositionUnresolved, receiptReviewRequired }: {
  storageInvalid: boolean; thisPositionUnresolved: boolean; receiptReviewRequired: boolean;
}): string {
  return storageInvalid ? "Local compound history cannot be verified. Check previous signatures and balance accounts before repeating an earlier operation."
    : thisPositionUnresolved ? "A previous compound transaction is unresolved. Verify its signature before repeating that operation; new transactions are available."
      : receiptReviewRequired ? "A previous compound transaction finalized, but its harvest details need verification. New transactions are available." : "";
}

/**
 * Where the controller's one error shows: on the selected position, on a recovery (by its receipt), or on the selected or
 * history attempt it belongs to. A cleanup batch error takes the general slot.
 */
export function compoundErrorView({ errorState, identity, wallet, visibleAttempt, historyAttempt, batchError }: {
  errorState: CompoundErrorState; identity: string; wallet?: string;
  visibleAttempt: CompoundAttempt | null; historyAttempt: CompoundAttempt | null; batchError: string;
}) {
  const attemptMessage = (attempt: CompoundAttempt | null) => attempt && errorState.identity === `${attempt.wallet}:${attempt.positionMint}` &&
    errorState.signature === attempt.signature ? errorState.message : "";
  return {
    error: batchError || (!errorState.receiptSignature && (errorState.identity === null || errorState.identity === identity) ? errorState.message : ""),
    recoveryError: wallet && errorState.receiptSignature && errorState.identity?.startsWith(`${wallet}:`)
      ? { sourceSignature: errorState.receiptSignature, message: errorState.message } : null,
    attemptError: attemptMessage(visibleAttempt),
    historyAttemptError: attemptMessage(historyAttempt),
  };
}
