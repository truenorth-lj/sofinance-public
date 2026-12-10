import type { Dispatch, RefObject, SetStateAction } from "react";
import type { OpenFlowResult, OpenStepId, RhcOpenAttempt, RhcPoolView, WalletBalances } from "@/lib/dex/evm-client";
import { guardedWalletRequest, WalletRequestError } from "@/lib/rhc-wallet/eip1193";
import { finalizeRhcOpen } from "./rhc-open-api";
import { rhcOpenClient } from "./rhc-open-client";
import {
  isRhcOpenResult, rhcErrorMessage, rhcFinalizeFailure, rhcResponseError, rhcWalletAccountMatches,
  type RhcExecResult, type RhcOpenHistory, type RhcPrepareRequest, type RhcRangeChange, type RhcReceiptPoll, type RhcSent,
  type RhcSigned, type RhcWallet,
} from "./rhc-open-model";

const { isPermitExpired, requireRobinhoodChain, SIGNATURE_EXPIRED_MESSAGE, walletTxParams } = rhcOpenClient.open;
const { readWalletBalances, trackPositionId } = rhcOpenClient.exit;
const { assertRhcOpenAttempt, clearRhcOpenAttempt, isRhcTxHash, readRhcOpenAttempt, reconcileRhcOpenAttempt,
  RHC_HISTORY_ERROR, RHC_UNKNOWN_SEND, writeRhcOpenAttempt } = rhcOpenClient.attempt;

type Setter<T> = Dispatch<SetStateAction<T>>;

/**
 * Everything one committed render of the open panel hands to its commands: props, the render's state snapshot,
 * the identity refs (mounted / revision / running owner / committed command) and the state setters.
 * Commands read the snapshot exactly like closures over that render would.
 */
export type RhcOpenContext = {
  pool: RhcPoolView;
  wallet: RhcWallet | null;
  signingEnabled: boolean;
  receiptPoll?: RhcReceiptPoll;
  connectWallet?: () => Promise<RhcWallet>;
  onWalletChange?: (wallet: RhcWallet) => void;
  onOpened?: (positionId: string) => void;
  /** The command object published by this render; only it may start work. */
  command: object;
  state: {
    busy: boolean; walletChanged: boolean; side: 0 | 1; amount: string; halfWidth: number; tickOverride: number | null;
    result: OpenFlowResult | null; prepared: { request: RhcPrepareRequest } | null; step: OpenStepId | null;
    signed: RhcSigned | null; exec: RhcExecResult | null; balances: WalletBalances | null; history: RhcOpenHistory;
  };
  refs: { mounted: RefObject<boolean>; revision: RefObject<number>; running: RefObject<object | null>; committedCommand: RefObject<object | null> };
  set: {
    wallet: Setter<RhcWallet | null>; error: Setter<string | null>; busy: Setter<boolean>; walletChanged: Setter<boolean>;
    side: Setter<0 | 1>; amount: Setter<string>; halfWidth: Setter<number>; tickOverride: Setter<number | null>;
    rangeChanged: Setter<RhcRangeChange | null>; result: Setter<OpenFlowResult | null>; prepared: Setter<{ request: RhcPrepareRequest } | null>;
    step: Setter<OpenStepId | null>; signed: Setter<RhcSigned | null>; exec: Setter<RhcExecResult | null>; sent: Setter<RhcSent | null>;
    balances: Setter<WalletBalances | null>; positionsKey: Setter<number>;
  };
};

/** Live-session guard before any wallet prompt or state commit. */
export function assertAvailable({ wallet, pool, state, refs }: RhcOpenContext) {
  if (!wallet || !refs.mounted.current || state.walletChanged || pool.status !== "listed") throw new Error("Wallet or pool changed. Reconnect and preview again.");
  if (readRhcOpenAttempt(wallet.address)) throw new Error(RHC_UNKNOWN_SEND);
}

/** Revoke in-flight commands and drop the preview, signature and sent transaction. */
export function resetOpenFlow({ refs, set }: RhcOpenContext) {
  refs.committedCommand.current = null; refs.revision.current += 1;
  set.result(null); set.prepared(null); set.step(null); set.signed(null); set.exec(null); set.sent(null);
}

export const failOpenFlow = ({ set }: RhcOpenContext, e: unknown, fallback: string) => set.error(rhcErrorMessage(e, fallback));

/** Read-only wallet balances (ETH for gas + both pool tokens); refreshed after every confirmed transaction. */
export async function refreshBalances(ctx: RhcOpenContext, w: Pick<RhcWallet, "provider" | "address"> | null = ctx.wallet) {
  const { pool, refs: { mounted, revision }, set } = ctx;
  if (!w) return;
  const epoch = revision.current;
  try {
    const value = await readWalletBalances(w.provider, w.address, [pool.token0.address, pool.token1.address]);
    if (mounted.current && revision.current === epoch) set.balances(value);
  } catch { if (mounted.current && revision.current === epoch) set.balances(null); }
}

/** Server re-quote + simulation with the user's Permit2 signature; returns the unsigned `execute`. */
export async function finalizeOpen(ctx: RhcOpenContext, signedNow: RhcSigned, attempt: number, current: () => boolean): Promise<boolean> {
  const { wallet, state: { prepared }, set } = ctx;
  if (!wallet || !prepared) return false;
  if (isPermitExpired(signedNow.permit.sigDeadline)) throw new Error(SIGNATURE_EXPIRED_MESSAGE);
  const body = await finalizeRhcOpen(prepared.request, attempt, signedNow);
  if (!isRhcOpenResult(body)) throw new Error(rhcResponseError(body, "Finalize failed"));
  if (body.state === "failed") throw new Error(rhcFinalizeFailure(body.message));
  if (body.state === "needs_signature") throw new Error("Unexpected finalize response");
  if (!current()) throw new Error("Wallet or form changed; preview again.");
  assertAvailable(ctx);
  set.exec(body); set.step("execute");
  return true;
}

/** Wait for a sent attempt's receipt, track its position NFT, and settle the stored attempt. */
export async function observeOpenAttempt(ctx: RhcOpenContext, attempt: RhcOpenAttempt, current: () => boolean) {
  const { wallet, receiptPoll, onOpened, set } = ctx;
  if (!wallet || !attempt.hash) throw new Error(RHC_UNKNOWN_SEND);
  set.sent({ kind: attempt.kind, hash: attempt.hash, status: "pending" });
  const outcome = await reconcileRhcOpenAttempt(attempt, wallet.provider, current, receiptPoll);
  if (!current()) return null;
  if (outcome.positionId && !trackPositionId(attempt.wallet, outcome.positionId).includes(outcome.positionId)) throw new Error(RHC_HISTORY_ERROR);
  if (outcome.status !== "timeout") clearRhcOpenAttempt(attempt);
  set.sent({ kind: attempt.kind, hash: attempt.hash, ...outcome });
  if (outcome.positionId) { set.positionsKey(k => k + 1); onOpened?.(outcome.positionId); }
  if (outcome.status !== "timeout") void refreshBalances(ctx);
  return outcome.status;
}

/**
 * Send one approve/execute transaction: chain and account re-checks, the durable attempt record written before the
 * wallet prompt, `eth_sendTransaction` through the signing guard, then the receipt.
 */
export async function sendOpenTx(ctx: RhcOpenContext, kind: RhcSent["kind"], tx: Parameters<typeof walletTxParams>[0], current: () => boolean) {
  const { wallet, pool, state: { signed }, set } = ctx;
  if (!wallet) return null;
  await requireRobinhoodChain(wallet.provider);
  if (!current()) throw new Error("Wallet or form changed; transaction not sent.");
  const accounts = await wallet.provider.request({ method: "eth_accounts" });
  if (!current() || !rhcWalletAccountMatches(accounts, wallet.address)) {
    throw new Error("Wallet account changed; reconnect and preview again. Transaction not sent.");
  }
  assertAvailable(ctx);
  if (kind === "execute" && (!signed || isPermitExpired(signed.permit.sigDeadline))) throw new Error(SIGNATURE_EXPIRED_MESSAGE);
  const attempt: RhcOpenAttempt = { version: 1, id: crypto.randomUUID(), wallet: wallet.address, poolId: pool.poolId,
    kind, hash: null, createdAt: Date.now() };
  writeRhcOpenAttempt(attempt, null);
  if (!current()) { clearRhcOpenAttempt(attempt); throw new Error("Wallet or form changed; transaction not sent."); }
  assertRhcOpenAttempt(attempt);
  let hash: unknown;
  try { hash = await guardedWalletRequest(wallet.provider, "eth_sendTransaction", [walletTxParams(tx)]); }
  catch (e) {
    if (e instanceof WalletRequestError && (e.code === "rejected" || e.code === "signing-disabled")) clearRhcOpenAttempt(attempt);
    throw e;
  }
  if (!isRhcTxHash(hash)) throw new Error(RHC_UNKNOWN_SEND);
  // Keep the returned hash even if the panel closed or the wallet changed during its prompt.
  const sentAttempt = { ...attempt, hash };
  if (current()) set.sent({ kind, hash, status: "pending" });
  writeRhcOpenAttempt(sentAttempt, attempt);
  if (!current()) return null;
  return observeOpenAttempt(ctx, sentAttempt, current);
}
