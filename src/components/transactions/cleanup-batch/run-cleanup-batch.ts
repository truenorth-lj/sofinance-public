/**
 * The cleanup batch command: prepare, sign once, broadcast, then confirm until the batch settles. Called by the
 * controller hook with its session; the hook's state is only touched through the session and `setStageState`.
 */
import type { VersionedTransaction } from "@solana/web3.js";
import { compoundAttemptKey, type CompoundReceipt } from "@sofinance/engine/compound-attempt";
import { prepareIsStale } from "@sofinance/engine/fresh-blockhash";
import type { CleanupBatchPrepared } from "@/lib/compound-cleanup-batch-types";
import { ApiRequestError } from "@/lib/public-error";
import { batchUnresolved, cleanupBatchKey, persistCleanupBatch, pruneCleanedReceipts, type CleanupBatchAttempt } from "@/lib/compound-cleanup-batch-attempt";
import { CLEANUP_DID_NOT_COMPLETE, cleanupBatchSettlement } from "@/lib/compound-cleanup-settlement";
import { cleanupOutcome, REPORTABLE_CLEANUP_REASONS, type CleanupBatchOutcome, type CleanupBroadcastIssue } from "@/lib/cleanup-outcome";
import { createRebroadcaster, type CleanupRebroadcaster } from "@/lib/cleanup-rebroadcast";
import { captureCleanupFailure, captureWalletReturnedTxFailure } from "@/lib/sentry/capture";
import { safeLocalStorage } from "@/lib/safe-storage";
import { broadcastSignedCleanup, prepareCleanupBatch, refreshCleanupBatch } from "./cleanup-batch-client";
import { CLEANUP_NOT_READY, CLEANUP_TAB_CHANGED, type CleanupBatchStage } from "./cleanup-batch-model";
import { cleanupSourceAccounts, signedCleanupBatch, unsignedCleanupBatch, type SignedCleanup } from "./cleanup-batch-validation";
import type { CleanupBatchSession } from "./cleanup-batch-session";
import { settleSignedBatch, type CleanupConfirmTiming } from "./settle-cleanup-batch";

export type CleanupBatchHooks = { onStage?: (stage: CleanupBatchStage) => void; confirm?: CleanupConfirmTiming };

/** The controller state the command reads (as of the render that created `start`) and the refs it shares. */
type CleanupBatchRun = CleanupBatchSession & {
  loaded: string | null; invalid: boolean; attempt: CleanupBatchAttempt | null;
  running: { current: boolean }; checking: { readonly current: boolean }; generation: { readonly current: number };
  setStageState: (stage: CleanupBatchStage | null) => void;
  /** The background confirmation (pending transactions only), run again once the command ends. */
  reconcile: () => Promise<void>;
};

/** One run's wallet, receipts and fences. `fence` throws once anything this run relies on changed. */
type RunScope = {
  run: CleanupBatchRun; wallet: string; receipts: CompoundReceipt[];
  fence: () => void;
  setStage: (stage: CleanupBatchStage) => void;
  /** Save `attempt` as this run's and this tab's batch record. */
  persist: (attempt: CleanupBatchAttempt) => void;
  /** The batch record as of the run's start, until `persist`. */
  batchRecord: () => string | null;
};

function runRefused(run: CleanupBatchRun, receipts: CompoundReceipt[]): boolean {
  const initial = run.latest.current, wallet = initial.wallet;
  return !wallet || run.loaded !== wallet || run.invalid || run.running.current || run.checking.current || batchUnresolved(run.attempt) || !receipts.length ||
    !initial.connection.connected || initial.connection.address !== wallet || initial.blocked || !initial.canStart();
}

function runScope(run: CleanupBatchRun, wallet: string, receipts: CompoundReceipt[], setStage: (stage: CleanupBatchStage) => void): RunScope {
  const initial = run.latest.current, { latest } = run;
  const selectedGeneration = run.generation.current;
  const attemptMints = [...new Set(receipts.map((receipt) => receipt.positionMint))];
  const compoundRecords = Object.fromEntries(attemptMints.map((mint) => [mint, safeLocalStorage().getItem(compoundAttemptKey(wallet, mint))]));
  let batchRecord = safeLocalStorage().getItem(cleanupBatchKey(wallet));
  const current = () => run.alive.current && run.generation.current === selectedGeneration && latest.current.wallet === wallet &&
    latest.current.identity === initial.identity && latest.current.connection.connected && latest.current.connection.address === wallet && !latest.current.blocked;
  return {
    run, wallet, receipts, setStage,
    fence: () => {
      // Admission may be revoked by confirmation readback without a wallet/record change or React commit.
      if (!current() || !latest.current.canStart()) throw new Error("Wallet, position, or authorization changed; cleanup stopped");
      if (attemptMints.some((mint) => safeLocalStorage().getItem(compoundAttemptKey(wallet, mint)) !== compoundRecords[mint]) ||
        safeLocalStorage().getItem(cleanupBatchKey(wallet)) !== batchRecord) throw new Error(CLEANUP_TAB_CHANGED);
    },
    persist: (attempt) => { batchRecord = persistCleanupBatch(safeLocalStorage(), attempt); run.record.current = batchRecord; run.setAttempt(attempt); },
    batchRecord: () => batchRecord,
  };
}

type CleanupRunTiming = { blockhashFetchedAt: number; signedAt?: number; broadcastAt?: number; confirmedAt?: number };

function preparedIsStale(prepared: CleanupBatchPrepared) {
  return prepared.transactions.some((item) => prepareIsStale(item.summary));
}

/** Simulate, then take the freshest blockhash immediately before the wallet prompt. Rebuild if that window is already stale. */
async function prepareFreshBatch(scope: RunScope, accounts: ReturnType<typeof cleanupSourceAccounts>): Promise<CleanupBatchPrepared> {
  const { wallet, fence } = scope;
  let prepared = await prepareCleanupBatch(wallet, accounts);
  fence();
  if (!prepared.transactions.length) return prepared;
  if (preparedIsStale(prepared)) {
    prepared = await prepareCleanupBatch(wallet, accounts);
    fence();
  }
  prepared = await refreshCleanupBatch(wallet, prepared);
  fence();
  if (preparedIsStale(prepared)) {
    prepared = await prepareCleanupBatch(wallet, accounts);
    fence();
    prepared = await refreshCleanupBatch(wallet, prepared);
    fence();
  }
  return prepared;
}

/** Prepare and check the batch, then ask the wallet once to sign every transaction of it. */
async function prepareAndSign(scope: RunScope, timing: CleanupRunTiming): Promise<{ prepared: CleanupBatchPrepared; signedResults: SignedCleanup[] }> {
  const { run, wallet, receipts, fence } = scope;
  fence();
  if (scope.batchRecord() !== run.record.current) throw new Error(CLEANUP_TAB_CHANGED);
  const accounts = cleanupSourceAccounts(receipts, wallet);
  const prepared = await prepareFreshBatch(scope, accounts);
  timing.blockhashFetchedAt = prepared.blockhashFetchedAt ?? Date.now();
  const unsigned = unsignedCleanupBatch(prepared, wallet, receipts, accounts);
  if (unsigned.length > 1 && !run.latest.current.connection.signAllTransactions) throw new Error("This wallet does not support one-approval batch signing. Use a wallet with signAllTransactions support to clean all balances together.");
  let signed: VersionedTransaction[] = [];
  if (unsigned.length) {
    scope.setStage("wallet"); fence();
    signed = unsigned.length === 1
      ? [await run.latest.current.connection.signTransaction(unsigned[0]!.tx)]
      : await run.latest.current.connection.signAllTransactions!(unsigned.map((item) => item.tx));
    fence();
  }
  timing.signedAt = Date.now();
  const signedResults = signedCleanupBatch(signed, unsigned, prepared, wallet, captureWalletReturnedTxFailure);
  fence();
  return { prepared, signedResults };
}

const sentNothing = (outcome: PromiseSettledResult<unknown>) =>
  outcome.status === "rejected" && outcome.reason instanceof ApiRequestError && outcome.reason.sent === false;

/**
 * Broadcast all signed chunks while their shared validity window remains fresh; confirmation is independent and
 * restartable. Each signature's exact bytes stay in `resenders` (memory only) so they can be sent again.
 */
async function broadcastSigned(scope: RunScope, prepared: CleanupBatchPrepared, signedResults: SignedCleanup[],
  resenders: Map<string, () => Promise<unknown>>, rebroadcaster: CleanupRebroadcaster, issues: CleanupBroadcastIssue[]) {
  const { wallet, fence } = scope;
  const rebroadcastPermits = new Map<string, string>();
  const sendSigned = async (index: number, rebroadcast = false) => {
    const signed = signedResults[index]!;
    const response = await broadcastSignedCleanup(wallet, prepared.transactions[index]!, signed, {
      rebroadcast, rebroadcastPermit: rebroadcastPermits.get(signed.signature),
    });
    if (response.rebroadcastPermit) rebroadcastPermits.set(signed.signature, response.rebroadcastPermit);
    return response;
  };
  signedResults.forEach((result, index) => resenders.set(result.signature, () => sendSigned(index, true)));
  const outcomes = await Promise.allSettled(signedResults.map(async (_result, index) => {
    fence();
    return sendSigned(index);
  }));
  fence();
  // A rejection that is not "the server sent nothing" is not a settled fact: keep the signature, say what happened.
  outcomes.forEach((outcome, index) => {
    const signature = signedResults[index]!.signature;
    if (outcome.status === "fulfilled") { rebroadcaster.markSent(signature); return; }
    const rejected = outcome.reason instanceof ApiRequestError && outcome.reason.sent === false;
    issues.push({ signature, kind: rejected ? "rejected" : "unknown", message: outcome.reason instanceof Error ? outcome.reason.message : "Cleanup request failed" });
    if (!rejected) rebroadcaster.markSent(signature);
  });
  return outcomes;
}

/**
 * Prepares, signs (one approval) and broadcasts the cleanup of `receipts`, then waits for the signed batch to settle
 * on Solana before the cleanup row is marked done. An on-chain failure (or a confirm that never settles) is a failure
 * so compound all can send the user to recovery. The Compound screen ignores the return value and reads the
 * controller's state, as before. The prepared transaction carries a compute-unit limit and a floored priority fee
 * (so a server-broadcast cleanup is not dropped under load); while Solana has not seen the signature, the same
 * signed bytes are sent again until they expire. `onStage` mirrors `stage`.
 */
export async function runCleanupBatch(run: CleanupBatchRun, receipts: CompoundReceipt[], hooks: CleanupBatchHooks = {}): Promise<CleanupBatchOutcome> {
  const { latest, alive } = run;
  const wallet = latest.current.wallet;
  if (!wallet || runRefused(run, receipts)) return { status: "refused", error: CLEANUP_NOT_READY };
  const last = { stage: "preparing" as CleanupBatchStage };
  const setStage = (next: CleanupBatchStage) => { last.stage = next; run.setStageState(next); hooks.onStage?.(next); };
  const startedAt = Date.now();
  const timing: CleanupRunTiming = { blockhashFetchedAt: startedAt };
  const issues: CleanupBroadcastIssue[] = [];
  const rebroadcaster = createRebroadcaster();
  /** The exact signed bytes stay in memory only; a reload keeps the signature and confirms it, but cannot send it again. */
  const resenders = new Map<string, () => Promise<unknown>>();
  const scope = runScope(run, wallet, receipts, setStage);
  run.running.current = true; run.setError(""); setStage("preparing");
  let durable: CleanupBatchAttempt | null = null;
  let outcomeError = "";
  try {
    const { prepared, signedResults } = await prepareAndSign(scope, timing);
    durable = { version: 1, wallet, createdAt: Date.now(), receipts, alreadyClosed: prepared.alreadyClosed,
      transactions: signedResults.map((result, index) => ({ signature: result.signature, summary: prepared.transactions[index]!.summary, status: "pending" })) };
    scope.persist(durable);
    latest.current.onReceipts(pruneCleanedReceipts(safeLocalStorage(), durable));
    setStage("broadcasting");
    const outcomes = await broadcastSigned(scope, prepared, signedResults, resenders, rebroadcaster, issues);
    timing.broadcastAt = Date.now();
    // Every request began inside the validity window. Save known rejections in one fenced update.
    // Unknown transport outcomes retain their signatures; never ask the wallet to sign again.
    if (outcomes.some(sentNothing)) {
      durable = { ...durable, transactions: durable.transactions.map((tx, index) =>
        sentNothing(outcomes[index]!) ? { ...tx, unsent: true, status: "failed" } : tx) };
      scope.persist(durable);
    }
  } catch (caught) {
    const message = caught instanceof Error ? caught.message : "Cleanup stopped; signed transactions will be checked";
    if (alive.current && latest.current.wallet === wallet) run.setError(message);
    outcomeError = message;
  }
  // Confirm signed transactions even if broadcast threw: they may already be on Solana, and must never be signed again.
  // The cleanup row is done only after the batch settles; an on-chain failure (or a wait that expires) goes to recovery.
  if (durable && cleanupBatchSettlement(durable) === "pending" && alive.current && latest.current.wallet === wallet) {
    setStage("confirming");
    const resend = { rebroadcaster, send: (signature: string) =>
      resenders.get(signature)?.() ?? Promise.reject(new Error("Signed cleanup transaction is not available to send again")) };
    try { durable = await settleSignedBatch(run, wallet, durable, hooks.confirm, resend); }
    catch (caught) { if (!outcomeError) outcomeError = caught instanceof Error ? caught.message : CLEANUP_DID_NOT_COMPLETE; }
    timing.confirmedAt = Date.now();
  }
  run.running.current = false;
  if (alive.current && latest.current.wallet === wallet) { run.setStageState(null); void run.reconcile(); }
  const outcome = cleanupOutcome({ durable, thrown: outcomeError, issues: [...issues, ...rebroadcaster.failures().map((message): CleanupBroadcastIssue => ({ signature: "", kind: "unknown", message }))] });
  if (outcome.status === "failed" && (REPORTABLE_CLEANUP_REASONS.includes(outcome.reason) || outcome.reason === "stopped" && last.stage !== "wallet")) {
    captureCleanupFailure(outcome.reason, { stage: last.stage, transactions: durable?.transactions.length ?? 0,
      sources: receipts.reduce((sum, receipt) => sum + receipt.compoundAccounts.length, 0), elapsedMs: Date.now() - startedAt,
      rebroadcasts: [...resenders.keys()].reduce((sum, signature) => sum + rebroadcaster.attemptsFor(signature), 0),
      blockhashToSignMs: timing.signedAt !== undefined ? timing.signedAt - timing.blockhashFetchedAt : undefined,
      signToBroadcastMs: timing.signedAt !== undefined && timing.broadcastAt !== undefined ? timing.broadcastAt - timing.signedAt : undefined,
      broadcastToConfirmMs: timing.broadcastAt !== undefined && timing.confirmedAt !== undefined ? timing.confirmedAt - timing.broadcastAt : undefined,
      detail: outcome.detail ?? (outcome.reason === "stopped" ? outcome.error : undefined) });
  }
  return outcome;
}
