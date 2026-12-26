"use client";
import "@/lib/engine-host";

import type { AtomicStatus } from "@/lib/attempt-status";
import { sendEvmCalls } from "@/lib/base-clmm/evm-steps-client";
import { dexTxAdapter, type DexDescriptor, type DexPreparedStep } from "@/lib/dex/client";
import type { Eip1193Provider } from "@/lib/rhc-wallet/eip1193";
import { createJupiterRelayStore } from "@/lib/jupiter/browser-relay";
import { loadCleanupBatch } from "@/lib/compound-cleanup-batch-attempt";
import { ApiRequestError, resolveCompoundBroadcastFailure } from "@/lib/public-error";
import { pollSignature, runTx, TX_PREFLIGHT_POLICY, TxCancelCheckPendingError, TxLandedUnknownError, TxNotLandedError, TxRunError, TxVoidUnconfirmedError, TxNotSentError, TxWalletCancelledError, type PreparedTx, type RunTxOptions, type TxAdapter, type TxChainStatus, type TxStage, type TxWallet, type WaitVoided } from "@/lib/tx-pipeline";
import { compoundAllFlowFor, type CompoundAllRow, type RowStage } from "@/lib/compound-all/state";
import type { CleanupOutcome, CompoundAllDeps, RowContext, RowOutcome } from "@/lib/compound-all/runner";
import { beginDetachedWalletCheck } from "@/lib/compound-all/detached-wallet-check";
import {
  assertSolBudget, SOL_BALANCE_UNKNOWN, solBudgetFromCompoundSummary, solBudgetFromNetworkFee,
  type SolBudgetSlice,
} from "@/lib/compound-all/sol-budget";
import { COMPOUND_ALL_ESTIMATED_NETWORK_LAMPORTS_PER_TX } from "@/lib/compound-all/skip-threshold";
import type { PositionKey } from "@/lib/unified-positions/model";
import { abandonUnsentCompoundAttempt, loadCompoundAttempt, loadCompoundReceipts, persistCompoundAttempt, persistCompoundReceipt,
  removeConsumedCompoundReceipts, removeUnconfirmedCompoundReceipt, type CompoundAttempt, type CompoundPrepared, type CompoundReceipt } from "@sofinance/engine/compound-attempt";
import type { CompoundChainStatus, CompoundSummary } from "@sofinance/engine/compound-types";
import { beginPositionOp, trackPositionSignature } from "../../unified-positions/position-op-lock";
import { post } from "../compound/compound-client";
import { isSettledStatus, recoveryMayProceed, type AttemptResolution } from "../compound/compound-admission";
import { acceptRaydiumPrepared, requestRaydiumPrepare, type RaydiumSendTarget } from "../compound/raydium-compound-send";

/**
 * Compound all's per-row sends: each one is the position's existing compound flow, unchanged in its transaction,
 * fee and signing. Every Solana row goes through `runCompoundPosition` (`runTx`): Raydium prepares at
 * `/api/compound-prepare` and confirms at `/api/compound-confirm`; Meteora / Orca / Byreal (any registry DEX that
 * supports compound) prepare at `dexTxAdapter("compound")` and confirm on Solana. SOL budget, attempt persistence,
 * wallet-interrupt recovery and confirmation live in that one runner. A row is prepared only when the runner calls
 * it, right before its wallet prompt.
 */
type Storage = NonNullable<RunTxOptions["storage"]>;

const stageOf = (stage: TxStage): RowStage =>
  stage === "preparing" ? "preparing" : stage === "wallet" ? "awaiting-wallet" : stage === "checking" ? "checking" : "confirming";
const text = (error: unknown) => error instanceof Error && error.message ? error.message : "The transaction did not complete.";

export async function compoundEvmPosition(row: CompoundAllRow, context: RowContext, evm: { provider: Eip1193Provider; from: `0x${string}`; switchTo: (chainId: 4663 | 8453) => Promise<void> } | null): Promise<RowOutcome> {
  if (!evm) return { status: "failed", error: "Connect an EVM wallet on Base to compound this position.", retryable: true, notSigned: true };
  if (!context.isCurrent()) return { status: "failed", error: "Cancelled before signing, so nothing was sent.", retryable: false, notSigned: true };
  const signatures: string[] = [];
  let planToken: string | undefined;
  for (let step = 1; step <= 8; step += 1) {
    context.onStage(step === 1 ? "preparing" : "awaiting-wallet");
    const response = await fetch(`/api/dex/${encodeURIComponent(row.dex)}/compound`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ owner: evm.from, positionKey: row.key, step, priorSignatures: signatures, ...(planToken ? { planToken } : {}) }),
    });
    const prepared = await response.json() as { error?: string; done?: boolean; planToken?: string; prepared?: { kind: string; to: `0x${string}`; data: `0x${string}`; value: string; chainId: 4663 | 8453 } };
    if (!response.ok || prepared.prepared?.kind !== "evm-tx") return { status: "failed", error: prepared.error || "This compound could not be prepared.", retryable: true, notSigned: signatures.length === 0 };
    planToken = prepared.planToken;
    context.onStage("awaiting-wallet");
    if (prepared.prepared.chainId === 8453 || prepared.prepared.chainId === 4663) await evm.switchTo(prepared.prepared.chainId);
    const [hash] = await sendEvmCalls({ provider: evm.provider, from: evm.from, switchTo: evm.switchTo, calls: [prepared.prepared] });
    signatures.push(hash!);
    if (prepared.done) return { status: "done", signature: hash! };
  }
  return { status: "failed", error: "This compound could not be prepared.", retryable: true, notSigned: signatures.length === 0 };
}

/**
 * Fresh fee-payer SOL for the gate: the `walletLamports` the server read while preparing this row (Raydium: the
 * simulation's `solBefore`; Meteora / Orca: the wallet account read), through the server RPC pool. The browser never
 * reads the balance itself (its endpoint is the public mainnet RPC, which rate-limits). `fetch` is an injected seam only;
 * nothing supplies one in production. Never skip the check — an unknown balance refuses the prompt. There is no
 * min-cache: a later observation that already reflects a landed debit is used as-is, and a settled
 * reserve is only dropped (not subtracted again).
 */
async function resolveFeePayerLamports(
  observed: bigint | undefined,
  fetch?: () => Promise<bigint>,
): Promise<bigint> {
  if (observed !== undefined) return observed;
  if (fetch) {
    try { return await fetch(); } catch { /* refuse below */ }
  }
  throw new Error(SOL_BALANCE_UNKNOWN);
}

/** Persist this compound's harvest receipt; do not overwrite another position's in-flight saved attempt. */
function persistRaydiumAttemptIfCurrent(storage: Storage, attempt: Extract<CompoundAttempt, { kind: "compound" }>) {
  const receipt: CompoundReceipt = { wallet: attempt.wallet, positionMint: attempt.positionMint,
    sourceSignature: attempt.signature, compoundAccounts: attempt.summary.compoundAccounts };
  persistCompoundReceipt(storage, receipt, true);
  const saved = loadCompoundAttempt(storage, attempt.wallet, attempt.positionMint);
  if (saved.attempt && saved.attempt.signature !== attempt.signature) return "archived";
  persistCompoundAttempt(storage, attempt);
  return "current";
}
export const ROW_STILL_CONFIRMING = "This compound is still confirming. Check it in Activity before trying again.";
export const ROW_MAY_BE_ON_CHAIN = "This compound may already be on-chain. Check it in Activity before trying again.";
export const ROW_LOCKED = "Another transaction on this position is still in progress. Try again when it finishes.";
const CLEANUP_PENDING = "A cleanup of earlier harvest accounts is still being checked. Try again once it settles.";

const walletCancelled = (error: unknown) => error instanceof TxWalletCancelledError ? error
  : error instanceof TxRunError && error.cause instanceof TxWalletCancelledError ? error.cause : null;
const unwrap = (error: unknown) => error instanceof TxRunError && error.cause ? error.cause : error;
/** Flags set from the error's type, not from its message text. */
function unconfirmedFlags(error: unknown): { outcomeUnconfirmed?: boolean; couldntSend?: boolean } {
  const inner = unwrap(error);
  if (inner instanceof TxVoidUnconfirmedError) return { outcomeUnconfirmed: true };
  if (inner instanceof TxLandedUnknownError) return { outcomeUnconfirmed: true, couldntSend: true };
  const cancelled = walletCancelled(error);
  if (cancelled && !cancelled.walletRejected) return { outcomeUnconfirmed: true, couldntSend: true };
  return {};
}

/** A pipeline failure as a row outcome: only a send that cannot have landed may be retried (a retry prepares anew). */
export function rowFailureOf(error: unknown, notSignedYet: boolean): RowOutcome {
  // runTx refused before preparing (a cancelled send of this position is still being checked): nothing was sent, and
  // a Retry now would only be refused again, so the row offers Skip only (PM review of #535).
  if (error instanceof TxCancelCheckPendingError) return { status: "failed", error: error.message, retryable: false, notSigned: true };
  // The wallet threw after we asked it to send, but it was not an explicit "no": the transaction may still land (the
  // pipeline keeps checking Solana). Skip only; the row says "Couldn't send", not "Rejected in wallet" (PM review of #536).
  const cancelled = walletCancelled(error);
  if (cancelled && !cancelled.walletRejected) {
    return { status: "failed", error: error instanceof Error ? error.message : cancelled.message, retryable: false, ...unconfirmedFlags(error) };
  }
  if (error instanceof TxRunError) {
    // The pipeline marks every wallet "no" non-retryable for its toast; in the checklist the user's explicit no is answered with Retry.
    if (error.kind === "rejected") return { status: "rejected", error: error.message, retryable: true };
    // Said no in the wallet and Solana confirmed nothing landed: still the user's no, so Retry asks again.
    if (error.kind === "not-sent" && error.cause instanceof TxNotLandedError && error.cause.walletRejected) {
      return { status: "rejected", error: error.message, retryable: true };
    }
    // Every other kind honors the pipeline's own retryable (e.g. new terms to accept: no Retry).
    if (error.kind === "expired") return { status: "expired", error: error.message, retryable: error.retryable };
    if (error.kind === "not-sent") return { status: "failed", error: error.message, retryable: error.retryable, notSigned: true, ...unconfirmedFlags(error) };
    if (error.kind === "failed") return { status: "failed", error: error.message, retryable: error.retryable, ...unconfirmedFlags(error) };
    return { status: "failed", error: error.message, retryable: false, ...unconfirmedFlags(error) };
  }
  return notSignedYet ? { status: "failed", error: text(error), retryable: true, notSigned: true } : { status: "failed", error: text(error), retryable: false, ...unconfirmedFlags(error) };
}
function chainOutcome(status: TxChainStatus, signature: string): RowOutcome {
  if (status === "confirmed") return { status: "done", signature };
  if (status === "expired") return { status: "expired", error: "The transaction expired before it landed, so nothing changed.", retryable: true };
  if (status === "failed") return { status: "failed", error: "The transaction failed on Solana. Nothing changed except the network fee.", retryable: true };
  return { status: "failed", error: ROW_STILL_CONFIRMING, retryable: false, outcomeUnconfirmed: true };
}

type ConfirmTiming = { intervalMs?: number; maxWaitMs?: number; sleep?: (ms: number) => Promise<void> };
type CompoundConfirmReply = { status: AtomicStatus; signature: string; chainStatus?: CompoundChainStatus };
const ATOMIC: readonly AtomicStatus[] = ["pending", "expired", "failed", "success", "manual-review"];

/** `/api/compound-confirm` until the compound settles, pruning saved receipts exactly as the row's Compound does. */
async function confirmRaydium(storage: Storage, attempt: CompoundAttempt, timing: ConfirmTiming, onResolved?: (resolution: AttemptResolution) => void): Promise<RowOutcome> {
  const sleep = timing.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const deadline = Date.now() + (timing.maxWaitMs ?? 180_000);
  for (;;) {
    let checked: CompoundConfirmReply | null = null;
    try { checked = await post<CompoundConfirmReply>("/api/compound-confirm", { wallet: attempt.wallet, attempt }, AbortSignal.timeout(15_000)); } catch { /* keep polling */ }
    if (checked && (checked.signature !== attempt.signature || !ATOMIC.includes(checked.status))) {
      return { status: "failed", error: "Transaction verification returned signature or status mismatch", retryable: false };
    }
    if (checked) {
      if (isSettledStatus(checked.status)) onResolved?.({ signature: checked.signature, status: checked.status, chainStatus: checked.chainStatus });
      const executed = checked.chainStatus === "success" || checked.status === "success";
      if (checked.status === "success") removeConsumedCompoundReceipts(storage, attempt);
      if (checked.status === "failed" || checked.status === "expired") removeUnconfirmedCompoundReceipt(storage, attempt);
      if (executed) return { status: "done", signature: attempt.signature };
      if (checked.status === "failed") return chainOutcome("failed", attempt.signature);
      if (checked.status === "expired") return chainOutcome("expired", attempt.signature);
      if (checked.status === "manual-review") return { status: "failed", error: ROW_MAY_BE_ON_CHAIN, retryable: false, outcomeUnconfirmed: true };
    }
    if (Date.now() >= deadline) return chainOutcome("pending", attempt.signature);
    await sleep(timing.intervalMs ?? 4_000);
  }
}

type RowRefusal = Exclude<RowOutcome, { status: "done" } | { status: "check-pending" } | { status: "confirm-pending" }>;
export const ROW_EARLIER_COMPOUND = "An earlier compound is still being checked on Solana. Retry once it settles, or skip this position.";
export const ROW_RECORDS_INVALID = "Local compound records need verification first. Check them on the position's Compound screen.";

/**
 * The admission the row's Compound and the cleanup batch use (`canStart` in `use-compound-controller.ts`): no new
 * Raydium transaction while the saved compound attempt is unreadable, or not yet settled on Solana. A saved attempt
 * this run has not seen settle is checked once with `/api/compound-confirm` (read-only; nothing is pruned here).
 */
async function savedAttemptAdmission(storage: Storage, wallet: string, positionMint: string, resolved: Map<string, AttemptResolution>): Promise<RowRefusal | null> {
  const saved = loadCompoundAttempt(storage, wallet, positionMint);
  if (saved.invalid) return { status: "failed", error: ROW_RECORDS_INVALID, retryable: false, notSigned: true };
  const attempt = saved.attempt;
  if (!attempt || recoveryMayProceed(resolved.get(attempt.signature) ?? null)) return null;
  let checked: CompoundConfirmReply | null = null;
  try { checked = await post<CompoundConfirmReply>("/api/compound-confirm", { wallet, attempt }, AbortSignal.timeout(15_000)); } catch { /* unknown: not admitted */ }
  if (checked && checked.signature === attempt.signature && ATOMIC.includes(checked.status)) {
    const resolution = { signature: checked.signature, status: checked.status, chainStatus: checked.chainStatus };
    if (recoveryMayProceed(resolution)) { resolved.set(attempt.signature, resolution); return null; }
  }
  return { status: "failed", error: ROW_EARLIER_COMPOUND, retryable: true, notSigned: true };
}

type RaydiumRowInput = {
  wallet: TxWallet; positionMint: string; storage: Storage; context: RowContext;
  waitVoided?: WaitVoided; signal?: AbortSignal; confirm?: ConfirmTiming;
  /** Called when `/api/compound-confirm` settles this row's compound (success, failed or expired). */
  onResolved?: (resolution: AttemptResolution) => void;
  /** Compound all: do not hold the runner for the 20 s wallet-error check. */
  detachChecking?: boolean;
  check?: { windowMs?: number; sleep?: (ms: number) => Promise<void> };
  /** Compound all Phase B: return after send and confirm in the background. */
  overlapConfirm?: boolean;
  /** In-flight SOL claims for other rows of this run (shared fee payer / ATAs). */
  reserves?: Map<string, SolBudgetSlice>;
  /** Injected fee-payer SOL read for a Raydium prepare summary without walletLamports (tests; no production default). */
  getFeePayerLamports?: () => Promise<bigint>;
};

const CANCELLED_BEFORE_SIGN = "Cancelled before signing, so nothing was sent.";

type SharedCompoundInput<Input, Prepared extends PreparedTx> = {
  wallet: TxWallet; storage: Storage; context: RowContext;
  adapter: TxAdapter<Input, Prepared>; adapterInput: Input;
  reserveKey: string; reserves?: Map<string, SolBudgetSlice>;
  gate?: (prepared: Prepared) => void;
  persistSent?: (signature: string, prepared: Prepared) => void;
  /** After persist, before confirm: a finished-but-unexpected send (registry multi-step) stops here. */
  afterSend?: (prepared: Prepared) => RowOutcome | null;
  confirm: (signature: string, prepared: Prepared) => Promise<RowOutcome>;
  interruptLanded: (signature: string, prepared: Prepared) => Promise<RowOutcome>;
  mapUnsentFailure: (error: unknown, prompted: boolean) => RowOutcome;
  mapSentFailure: (error: unknown) => RowOutcome;
  detachChecking?: boolean; overlapConfirm?: boolean;
  check?: { windowMs?: number; sleep?: (ms: number) => Promise<void> };
  simulate?: RunTxOptions["simulate"]; waitVoided?: WaitVoided; signal?: AbortSignal;
  voidPrompt?: RunTxOptions["voidPrompt"]; inlineFailure?: boolean; scope?: string;
};

/**
 * One Solana compound through `runTx`: prepare (the adapter), SOL budget (`gate`), wallet send, persist, then
 * confirm. Wallet-interrupt recovery and confirm-overlap are the same for Raydium and registry DEXes.
 */
async function runCompoundPosition<Input, Prepared extends PreparedTx>(input: SharedCompoundInput<Input, Prepared>): Promise<RowOutcome> {
  const { wallet, storage, context } = input;
  let preparedSeen: Prepared | undefined;
  let prompted = false;
  const sent = await runTx(input.adapter, input.adapterInput, {
    wallet, storage, isCurrent: context.isCurrent,
    onStage: (stage, detail) => context.onStage(stageOf(stage), detail?.signature),
    onPrepared: (prepared) => {
      preparedSeen = prepared;
      input.gate?.(prepared);
      prompted = true;
    },
    ...(input.scope ? { scope: input.scope } : {}),
    ...(input.inlineFailure ? { inlineFailure: true } : {}),
    ...(input.detachChecking ? { detachChecking: true } : {}),
    ...(input.simulate ? { simulate: input.simulate } : {}),
    ...(input.waitVoided ? { waitVoided: input.waitVoided } : {}),
    ...(input.signal ? { signal: input.signal } : {}),
    ...(input.voidPrompt ? { voidPrompt: input.voidPrompt, waitVoided: input.waitVoided, signal: input.signal } : {}),
  }).then((result) => ({ kind: "sent" as const, result }), (error: unknown) => {
    const cancelled = walletCancelled(error);
    if (input.detachChecking && cancelled && preparedSeen) return { kind: "checking" as const, cancelled, prepared: preparedSeen };
    input.reserves?.delete(input.reserveKey);
    return { kind: "unsent" as const, outcome: input.mapUnsentFailure(error, prompted) };
  });
  if (sent.kind === "checking") {
    context.onStage("checking");
    const { cancelled, prepared } = sent;
    return {
      status: "check-pending",
      release: beginDetachedWalletCheck(cancelled, {
        confirmLanded: (signature) => input.interruptLanded(signature, prepared),
        onLateLanded: (_signature, outcome) => context.onLateOutcome?.(outcome),
        ...(input.check ?? {}),
      }),
    };
  }
  if (sent.kind === "unsent") return sent.outcome;
  const landed = sent.result;
  try {
    input.persistSent?.(landed.signature, landed.prepared);
    const early = input.afterSend?.(landed.prepared);
    if (early) return early;
    const confirm = () => {
      context.onStage("confirming", landed.signature);
      return input.confirm(landed.signature, landed.prepared);
    };
    if (input.overlapConfirm) return { status: "confirm-pending", signature: landed.signature, release: confirm() };
    return await confirm();
  } catch (error) {
    input.reserves?.delete(input.reserveKey);
    return input.mapSentFailure(error);
  }
}

type RaydiumPrepared = PreparedTx & {
  loaded: ReturnType<typeof acceptRaydiumPrepared>;
  feePayerLamports?: bigint;
};

function raydiumAttempt(wallet: string, positionMint: string, signature: string, summary: CompoundSummary): Extract<CompoundAttempt, { kind: "compound" }> {
  return { version: 1, kind: "compound", wallet, positionMint, signature, createdAt: Date.now(), summary };
}

/** Prepare / budget / cancel failures keep the pre-runTx Raydium mapping; a send that reached the wallet uses the pipeline. */
function raydiumUnsentFailure(error: unknown, prompted: boolean): RowOutcome {
  if (error instanceof TxCancelCheckPendingError) return rowFailureOf(error, true);
  if (prompted && error instanceof TxRunError) return rowFailureOf(error, false);
  const cause = unwrap(error);
  if (cause instanceof Error && cause.message === CANCELLED_BEFORE_SIGN) {
    return { status: "failed", error: CANCELLED_BEFORE_SIGN, retryable: false, notSigned: true };
  }
  const sent = cause instanceof ApiRequestError ? cause.sent : undefined;
  const outcome = resolveCompoundBroadcastFailure({ persisted: false, sent, message: text(cause) });
  return { status: "failed", error: outcome.error || text(cause), retryable: true, notSigned: true };
}

function raydiumSentFailure(storage: Storage, error: unknown, created: CompoundAttempt | undefined, persisted: boolean): RowOutcome {
  if (created && !persisted) return { status: "failed", error: text(error), retryable: false };
  if (error instanceof TxRunError) return rowFailureOf(error, false);
  const sent = error instanceof ApiRequestError ? error.sent : undefined;
  const outcome = resolveCompoundBroadcastFailure({ persisted, sent, message: text(error) });
  if (outcome.abandon && created) abandonUnsentCompoundAttempt(storage, created);
  // Before a signature exists nothing was sent: a retry prepares a fresh transaction.
  return { status: "failed", error: outcome.error || text(error), retryable: true, notSigned: true };
}

/** One Raydium position's compound, bound to nothing but its arguments (no selected position). */
export async function compoundRaydiumPosition(input: RaydiumRowInput): Promise<RowOutcome> {
  const { wallet, positionMint, storage, context } = input;
  const batch = loadCleanupBatch(storage, wallet.address);
  if (batch.invalid || batch.attempt?.transactions.some((tx) => !tx.unsent && !["success", "failed", "expired"].includes(tx.status))) {
    return { status: "failed", error: CLEANUP_PENDING, retryable: true, notSigned: true };
  }
  // Earlier harvest accounts are left to the final cleanup row (and /app/portfolio/recovery), never folded in here.
  const target: RaydiumSendTarget = { kind: "compound", wallet: wallet.address, positionMint, sourceSignatures: [] };
  let created: CompoundAttempt | undefined;
  let persisted = false;
  const adapter: TxAdapter<RaydiumSendTarget, RaydiumPrepared> = {
    flow: "compound",
    successTitle: "Compound confirmed",
    scope: () => positionMint,
    async prepare(request) {
      const response = await requestRaydiumPrepare(request);
      if (!context.isCurrent()) throw new Error(CANCELLED_BEFORE_SIGN);
      const loaded = acceptRaydiumPrepared(request, response as CompoundPrepared);
      let feePayerLamports: bigint | undefined;
      if (input.reserves && loaded.summary.operation === "compound") {
        const summary = loaded.summary as CompoundSummary;
        const observed = summary.walletLamports ? BigInt(summary.walletLamports) : undefined;
        feePayerLamports = await resolveFeePayerLamports(observed, input.getFeePayerLamports);
      }
      const permits = loaded.prepared as { sendPermit?: string; landedPermit?: string };
      return {
        transaction: loaded.unsigned, lastValidBlockHeight: loaded.summary.lastValidBlockHeight,
        sendPermit: permits.sendPermit, landedPermit: permits.landedPermit, positionMint,
        loaded, feePayerLamports,
      };
    },
  };
  return runCompoundPosition({
    wallet, storage, context, adapter, adapterInput: target, reserveKey: positionMint, reserves: input.reserves,
    gate: (prepared) => {
      if (!input.reserves || prepared.loaded.summary.operation !== "compound" || prepared.feePayerLamports === undefined) return;
      const slice = solBudgetFromCompoundSummary(prepared.loaded.summary as CompoundSummary);
      assertSolBudget(prepared.feePayerLamports, [...input.reserves.values(), slice]);
      input.reserves.set(positionMint, slice);
    },
    persistSent: (signature, prepared) => {
      created = raydiumAttempt(wallet.address, positionMint, signature, prepared.loaded.summary as CompoundSummary);
      persistCompoundAttempt(storage, created);
      persisted = true;
    },
    confirm: (signature) => confirmRaydium(storage, created ?? raydiumAttempt(wallet.address, positionMint, signature, {} as CompoundSummary), input.confirm ?? {}, input.onResolved),
    interruptLanded: async (signature, prepared) => {
      const attempt = raydiumAttempt(wallet.address, positionMint, signature, prepared.loaded.summary as CompoundSummary);
      persistRaydiumAttemptIfCurrent(storage, attempt);
      context.onStage("confirming", signature);
      return confirmRaydium(storage, attempt, input.confirm ?? {}, input.onResolved);
    },
    mapUnsentFailure: raydiumUnsentFailure,
    mapSentFailure: (error) => raydiumSentFailure(storage, error, created, persisted),
    detachChecking: input.detachChecking, overlapConfirm: input.overlapConfirm, check: input.check,
    waitVoided: input.waitVoided, signal: input.signal, voidPrompt: TX_PREFLIGHT_POLICY,
    inlineFailure: Boolean(input.detachChecking), scope: positionMint,
  });
}

type RegistryRowInput = {
  wallet: TxWallet; descriptor: DexDescriptor; positionKey: PositionKey; storage: Storage; context: RowContext;
  simulate?: RunTxOptions["simulate"]; waitVoided?: WaitVoided; signal?: AbortSignal;
  poll?: (input: { signature: string; lastValidBlockHeight: number }) => Promise<TxChainStatus>;
  /** Test seam for the position op lock's signature tracking. */
  track?: (positionKey: PositionKey, signature: string) => void;
  detachChecking?: boolean;
  check?: { windowMs?: number; sleep?: (ms: number) => Promise<void> };
  overlapConfirm?: boolean;
  reserves?: Map<string, SolBudgetSlice>;
};

/** One registry-DEX position's compound (Meteora / Orca / Byreal): `dexTxAdapter("compound")` through the shared runner. */
export async function compoundRegistryPosition(input: RegistryRowInput): Promise<RowOutcome> {
  const { wallet, descriptor, positionKey, storage, context } = input;
  return runCompoundPosition({
    wallet, storage, context, adapter: dexTxAdapter("compound"),
    adapterInput: { descriptor, positionKey, context: { step: 1, priorSignatures: [] }, relayStore: createJupiterRelayStore() },
    reserveKey: positionKey, reserves: input.reserves,
    gate: (prepared) => {
      if (!input.reserves) return;
      const slice = solBudgetFromNetworkFee(COMPOUND_ALL_ESTIMATED_NETWORK_LAMPORTS_PER_TX, 1, positionKey);
      const reported = prepared.result.walletLamports;
      // Absent or malformed: the balance is genuinely unknown, so refuse the prompt.
      if (reported === undefined || !/^\d+$/.test(reported)) throw new TxNotSentError(SOL_BALANCE_UNKNOWN);
      try { assertSolBudget(BigInt(reported), [...input.reserves.values(), slice]); }
      catch (error) { throw error instanceof TxNotSentError ? error : new TxNotSentError(text(error)); }
      input.reserves.set(positionKey, slice);
    },
    persistSent: (signature) => { (input.track ?? trackPositionSignature)(positionKey, signature); },
    afterSend: (prepared: DexPreparedStep) => prepared.result.done ? null
      : { status: "failed", error: "This compound has more steps than expected, so nothing more was sent.", retryable: false },
    confirm: async (signature, prepared) => {
      const status = await (input.poll ?? pollSignature)({ signature, lastValidBlockHeight: prepared.lastValidBlockHeight });
      return chainOutcome(status, signature);
    },
    interruptLanded: async (signature, prepared) => {
      (input.track ?? trackPositionSignature)(positionKey, signature);
      context.onStage("confirming", signature);
      const status = await (input.poll ?? pollSignature)({ signature, lastValidBlockHeight: prepared.lastValidBlockHeight });
      return chainOutcome(status, signature);
    },
    mapUnsentFailure: (error) => rowFailureOf(error, true),
    mapSentFailure: (error) => ({ status: "failed", error: text(error), retryable: false }),
    detachChecking: input.detachChecking, overlapConfirm: input.overlapConfirm, check: input.check,
    simulate: input.simulate, waitVoided: input.waitVoided, signal: input.signal,
    inlineFailure: true, scope: positionKey,
  });
}

type CompoundAllExecutorOptions = {
  wallet: TxWallet; storage: Storage;
  descriptorFor: (dex: CompoundAllRow["dex"]) => DexDescriptor | null;
  /** The existing cleanup batch (`useCleanupBatchController().start` wired in the UI PR) over the given receipts. */
  cleanupBatch: (receipts: CompoundReceipt[], onStage: (stage: RowStage) => void) => Promise<CleanupOutcome>;
  /** After every Raydium row (whatever its outcome): the selected-position screen re-reads the saved attempt and receipts. */
  onRaydiumSettled?: () => void;
  confirm?: ConfirmTiming;
  /** Injected fee-payer SOL read for a Raydium prepare summary without walletLamports (tests only; no default, so the browser never reads the balance). */
  getFeePayerLamports?: () => Promise<bigint>;
  /** Base compound. Absent when no EVM wallet is connected; those rows fail before a prompt. */
  evm?: { provider: Eip1193Provider; from: `0x${string}`; switchTo: (chainId: 4663 | 8453) => Promise<void> } | null;
};

/** The runner's dependencies: every row takes the position's op lock for its whole send, like the row's buttons. */
export function createCompoundAllExecutors(options: CompoundAllExecutorOptions): CompoundAllDeps {
  // Saved Raydium attempts seen settled on Solana in this run (the row's own confirmations and the admission checks).
  const resolved = new Map<string, AttemptResolution>();
  const reserves = new Map<string, SolBudgetSlice>();
  const { getFeePayerLamports } = options;
  const onResolved = (resolution: AttemptResolution) => { resolved.set(resolution.signature, resolution); };
  const dropReserve = (key: string) => { reserves.delete(key); };
  const settleReserve = (key: string, release: Promise<RowOutcome>) => release.finally(() => { dropReserve(key); options.onRaydiumSettled?.(); });
  async function raydiumRow(row: CompoundAllRow, context: RowContext): Promise<RowOutcome> {
    try {
      const blocked = await savedAttemptAdmission(options.storage, options.wallet.address, row.positionId, resolved);
      if (blocked) return blocked;
      if (!context.isCurrent()) return { status: "failed", error: "Cancelled before signing, so nothing was sent.", retryable: false, notSigned: true };
      const outcome = await compoundRaydiumPosition({ wallet: options.wallet, positionMint: row.positionId, storage: options.storage, context, onResolved,
        detachChecking: true, overlapConfirm: true, reserves, getFeePayerLamports, ...(options.confirm ? { confirm: options.confirm } : {}) });
      if (outcome.status === "check-pending" || outcome.status === "confirm-pending") {
        options.onRaydiumSettled?.();
        const release = settleReserve(row.positionId, outcome.release);
        return outcome.status === "check-pending"
          ? { status: "check-pending" as const, release }
          : { status: "confirm-pending" as const, signature: outcome.signature, release };
      }
      dropReserve(row.positionId);
      return outcome;
    } finally {
      if (![...reserves.keys()].includes(row.positionId)) options.onRaydiumSettled?.();
    }
  }
  return {
    async runRow(row, context) {
      const unlock = beginPositionOp(row.key);
      if (!unlock) return { status: "failed", error: ROW_LOCKED, retryable: true, notSigned: true };
      let detached = false;
      try {
        // The row's flow must still be what the registry says for its DEX.
        const descriptor = options.descriptorFor(row.dex);
        if (!descriptor || compoundAllFlowFor(descriptor) !== row.flow) return { status: "failed", error: "Compound is not available for this position.", retryable: false, notSigned: true };
        const outcome = row.flow === "native-harvest"
          ? await raydiumRow(row, context)
          : row.flow === "evm-registry"
            ? await compoundEvmPosition(row, context, options.evm ?? null)
            : await compoundRegistryPosition({ wallet: options.wallet, descriptor, positionKey: row.key, storage: options.storage, context,
              detachChecking: true, overlapConfirm: true, reserves });
        if (outcome.status === "check-pending" || outcome.status === "confirm-pending") {
          detached = true;
          const release = outcome.release.finally(() => {
            dropReserve(row.flow === "native-harvest" ? row.positionId : row.key);
            unlock();
          });
          return outcome.status === "check-pending"
            ? { status: "check-pending", release }
            : { status: "confirm-pending", signature: outcome.signature, release };
        }
        return outcome;
      } finally {
        if (!detached) unlock();
      }
    },
    async runCleanup(sources, context) {
      const saved = loadCompoundReceipts(options.storage, options.wallet.address);
      if (saved.invalid) return { status: "failed", error: "Local harvest account records need verification before cleanup can continue." };
      const receipts = saved.receipts.filter((receipt) => sources.includes(receipt.sourceSignature));
      // Nothing saved for this run's compounds: their accounts were already merged and closed.
      if (!receipts.length) return { status: "done" };
      const mints = [...new Set(receipts.map((receipt) => receipt.positionMint))];
      for (const mint of mints) {
        const blocked = await savedAttemptAdmission(options.storage, options.wallet.address, mint, resolved);
        if (blocked) return { status: "failed", error: blocked.error };
      }
      return options.cleanupBatch(receipts, context.onStage);
    },
  };
}
