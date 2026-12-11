import type { OpenStepId } from "@/lib/dex/evm-client";
import { guardedWalletRequest } from "@/lib/rhc-wallet/eip1193";
import { prepareRhcOpen } from "./rhc-open-api";
import { rhcOpenClient } from "./rhc-open-client";
import {
  formatRhcAmount, isRhcOpenResult, isRhcSignature, parseRhcDepositAmount, rhcErrorMessage, rhcFirstStep, rhcOpenTicks,
  rhcRangeChange, rhcResponseError, rhcTokenBalance, rhcWalletAccountMatches, type RhcPrepareRequest, type RhcSigned,
} from "./rhc-open-model";
import { connectRhcWallet } from "./rhc-open-wallet";
import {
  assertAvailable, failOpenFlow, finalizeOpen, observeOpenAttempt, refreshBalances, resetOpenFlow, sendOpenTx, type RhcOpenContext,
} from "./rhc-open-tx";

const { checkExecuteTx, checkTx, isPermitExpired, requireRobinhoodChain, SIGNATURE_EXPIRED_MESSAGE } = rhcOpenClient.open;

/** Release the single-command lock taken by `owner` and clear busy. */
function release({ refs: { running, mounted }, set }: RhcOpenContext, owner: object) {
  if (running.current === owner) { running.current = null; if (mounted.current) set.busy(false); }
}

async function connect(ctx: RhcOpenContext) {
  const { refs: { running, committedCommand, revision, mounted }, set } = ctx;
  if (running.current || committedCommand.current !== ctx.command) return;
  committedCommand.current = null;
  const owner = {}; running.current = owner;
  const epoch = revision.current;
  set.error(null); set.busy(true);
  try {
    const connected = await (ctx.connectWallet ?? connectRhcWallet)();
    if (!mounted.current || revision.current !== epoch) return;
    resetOpenFlow(ctx); set.walletChanged(false); set.wallet(connected);
    ctx.onWalletChange?.(connected);
    void refreshBalances(ctx, connected);
  } catch (e) { if (mounted.current) set.error(rhcErrorMessage(e, "Wallet connection failed")); } finally { release(ctx, owner); }
}

async function preview(ctx: RhcOpenContext) {
  const { wallet, pool, state: { side, amount, halfWidth, tickOverride }, refs: { running, committedCommand, revision, mounted }, set } = ctx;
  if (!wallet || pool.tick === null || running.current || committedCommand.current !== ctx.command) return;
  const owner = {}; running.current = owner;
  set.error(null); set.busy(true); resetOpenFlow(ctx);
  const epoch = revision.current;
  const current = () => mounted.current && revision.current === epoch;
  try {
    assertAvailable(ctx);
    const token = side === 0 ? pool.token0 : pool.token1;
    const wei = parseRhcDepositAmount(amount, token.decimals);
    // Always center on the current on-chain tick (or a prepare-returned tick the user has already confirmed).
    const ticks = rhcOpenTicks(pool, tickOverride, halfWidth);
    if (!ticks) throw new Error("This pool's on-chain price is not available yet.");
    const request: RhcPrepareRequest = { poolId: pool.poolId, user: wallet.address, depositToken: token.address, amount: wei.toString(),
      tickLower: ticks.tickLower, tickUpper: ticks.tickUpper };
    const body = await prepareRhcOpen(request);
    if (!current()) return;
    assertAvailable(ctx);
    if (!isRhcOpenResult(body)) throw new Error(rhcResponseError(body, "Preview failed"));
    const moved = rhcRangeChange(pool, halfWidth, ticks, body);
    if (moved) {
      set.rangeChanged(moved);
      set.result(null); set.prepared(null); set.step(null);
      return;
    }
    set.result(body); set.prepared({ request });
    const first = rhcFirstStep(body);
    if (first) set.step(first);
  } catch (e) { if (current()) set.error(rhcErrorMessage(e, "Preview failed")); } finally { release(ctx, owner); }
}

async function recheck(ctx: RhcOpenContext) {
  const { wallet, state: { history }, refs: { running, committedCommand, revision, mounted }, set } = ctx;
  if (!wallet || running.current || !history.attempt?.hash || committedCommand.current !== ctx.command) return;
  committedCommand.current = null;
  const owner = {}; running.current = owner;
  const epoch = revision.current;
  const current = () => mounted.current && revision.current === epoch;
  set.busy(true); set.error(null);
  // Recovery settles history only; it cannot reactivate an old execute or Permit2 signature.
  set.step(null); set.exec(null); set.signed(null); set.prepared(null); set.result(null);
  try { await observeOpenAttempt(ctx, history.attempt, current); }
  catch (e) { if (current()) failOpenFlow(ctx, e, "Unable to check the original transaction"); }
  finally { release(ctx, owner); }
}

async function runStep(ctx: RhcOpenContext, id: OpenStepId) {
  const { wallet, pool, signingEnabled, state: { result, prepared, busy, step, exec, signed }, refs: { running, committedCommand, revision, mounted }, set } = ctx;
  if (!wallet || !result || result.state !== "needs_signature" || !prepared || busy || running.current || id !== step || !signingEnabled || committedCommand.current !== ctx.command) return;
  committedCommand.current = null;
  const owner = {}; running.current = owner;
  const epoch = revision.current;
  const current = () => mounted.current && revision.current === epoch && running.current === owner;
  set.error(null); set.busy(true);
  try {
    assertAvailable(ctx);
    if (prepared.request.poolId !== pool.poolId || prepared.request.user.toLowerCase() !== wallet.address.toLowerCase()) throw new Error("Preview belongs to a different wallet or pool. Preview again.");
    if (id === "approve" && result.approvalTx) {
      checkTx(result.approvalTx, wallet.address, prepared.request.depositToken, "Approval");
      const status = await sendOpenTx(ctx, "approve", result.approvalTx, current);
      if (!current()) return;
      if (status === "success") set.step("sign");
      else if (status === "reverted") { set.step(null); throw new Error("Approval reverted on chain. Preview again."); }
      else if (status === "timeout") { set.step(null); throw new Error("Approval not confirmed yet. Check the explorer, then preview again."); }
    }
    if (id === "sign") {
      if (isPermitExpired(result.permit.sigDeadline)) throw new Error(SIGNATURE_EXPIRED_MESSAGE);
      await requireRobinhoodChain(wallet.provider);
      const accounts = await wallet.provider.request({ method: "eth_accounts" });
      if (!current() || !rhcWalletAccountMatches(accounts, wallet.address)) throw new Error("Wallet or form changed; preview again.");
      assertAvailable(ctx);
      if (isPermitExpired(result.permit.sigDeadline)) throw new Error(SIGNATURE_EXPIRED_MESSAGE);
      const signature = await guardedWalletRequest(wallet.provider, "eth_signTypedData_v4", [wallet.address, JSON.stringify(result.typedData)]);
      if (!isRhcSignature(signature)) throw new Error("Wallet returned an invalid signature");
      const signedNow: RhcSigned = { signature, permit: result.permit };
      if (!current()) return;
      assertAvailable(ctx);
      set.signed(signedNow);
      await finalizeOpen(ctx, signedNow, 0, current);
    }
    if (id === "execute") {
      if (!exec || !signed) return;
      if (isPermitExpired(signed.permit.sigDeadline)) throw new Error(SIGNATURE_EXPIRED_MESSAGE);
      checkExecuteTx(exec.tx, wallet.address);
      const status = await sendOpenTx(ctx, "execute", exec.tx, current);
      if (!current()) return;
      if (status === "success" || status === "timeout") set.step(null);
      if (status === "timeout") throw new Error("Not confirmed after 2 minutes. Check the explorer before trying again; do not resend.");
      if (status === "reverted") {
        // Design §3.10: one automatic re-quote reusing the same Permit2 signature; the user confirms once more.
        // The server enforces the retry budget and returns the "price moving too fast" failure after that.
        set.error("The transaction reverted on chain. Re-quoting…");
        if (await finalizeOpen(ctx, signed, exec.attempt + 1, current)) set.error(null);
      }
    }
  } catch (e) { if (current()) failOpenFlow(ctx, e, "Wallet request failed"); } finally { release(ctx, owner); }
}

/** Form edits invalidate the preview; Max fills the selected token's full wallet balance. */
function fillMax(ctx: RhcOpenContext) {
  const { pool, state: { balances, side }, set } = ctx;
  if (!balances) return;
  const token = side === 0 ? pool.token0 : pool.token1;
  const raw = side === 0 ? rhcTokenBalance(balances, pool.token0) : rhcTokenBalance(balances, pool.token1);
  set.amount(formatRhcAmount(raw, token.decimals, token.decimals));
  resetOpenFlow(ctx);
}

/** The panel's commands. `context` is read when a command runs and returns one committed render's snapshot. */
export function createRhcOpenActions(context: () => RhcOpenContext) {
  return {
    connect: () => connect(context()),
    preview: () => preview(context()),
    recheck: () => recheck(context()),
    runStep: (id: OpenStepId) => runStep(context(), id),
    refreshBalances: () => refreshBalances(context()),
    selectAsset: (id: string) => { const ctx = context(); ctx.set.side(Number(id) as 0 | 1); resetOpenFlow(ctx); },
    changeAmount: (value: string) => { const ctx = context(); ctx.set.amount(value); resetOpenFlow(ctx); },
    fillMax: () => fillMax(context()),
    changeRange: (halfWidth: number) => { const ctx = context(); ctx.set.halfWidth(halfWidth); resetOpenFlow(ctx); },
    confirmRange: (toTick: number) => { const { set } = context(); set.tickOverride(toTick); set.rangeChanged(null); },
  };
}
