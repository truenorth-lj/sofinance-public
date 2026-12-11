import type { OpenFlowResult, RhcPoolView, WalletBalances } from "@/lib/dex/evm-client";
import { useLocale } from "@/i18n/locale-context";
import { shortAddress } from "@/lib/format/address";
import { OPEN_COPY } from "@/lib/open-copy";
import { rhcOpenClient } from "./rhc-open-client";
import {
  formatRhcBalance, rhcOpenRangeSide, rhcTokenBalance, type RhcOpenHistory, type RhcRangeChange, type RhcWallet,
} from "./rhc-open-model";
import { RhcTxStatus } from "./rhc-tx-status";

const { RHC_HISTORY_ERROR, RHC_UNKNOWN_SEND } = rhcOpenClient.attempt;

/** Connected wallet, chain, and its ETH + pool token balances. */
export function RhcWalletSummary({ wallet, pool, balances }: { wallet: RhcWallet; pool: RhcPoolView; balances: WalletBalances | null }) {
  return <div className="mt-3 text-xs text-smoke">
    <p data-testid="wallet-address">{wallet.name}: {shortAddress(wallet.address)} · Robinhood Chain</p>
    {balances ? <p data-testid="wallet-balances">
      {formatRhcBalance(balances.eth)} ETH · {formatRhcBalance(rhcTokenBalance(balances, pool.token0), pool.token0.decimals)} {pool.token0.symbol} · {formatRhcBalance(rhcTokenBalance(balances, pool.token1), pool.token1.decimals)} {pool.token1.symbol}
    </p> : null}
  </div>;
}

/** A stored attempt blocks new opens: unreadable history, an unknown send, or a sent hash the user can re-check. */
export function RhcPendingAttempt({ history, busy, onRecheck }: { history: RhcOpenHistory; busy: boolean; onRecheck: () => void }) {
  const locale = useLocale();
  const copy = OPEN_COPY[locale].rhc;
  return <div className="mt-3 rounded-xl border border-amber-300/40 p-3 text-sm" role="status">
    <p>{history.invalid ? OPEN_COPY[locale].reason(RHC_HISTORY_ERROR) : history.attempt?.hash ? copy.checkOriginal : OPEN_COPY[locale].reason(RHC_UNKNOWN_SEND)}</p>
    {history.attempt?.hash ? <>
      <RhcTxStatus sent={{ kind: history.attempt.kind, hash: history.attempt.hash, status: "pending" }} />
      <button type="button" disabled={busy} onClick={onRecheck} className="mt-2 underline disabled:opacity-40">{copy.checkOriginalButton}</button>
    </> : null}
  </div>;
}

/** The prepare quote moved the range; the user confirms the new one before previewing again. */
export function RhcRangeChangedNotice({ rangeChanged, busy, onConfirm }: { rangeChanged: RhcRangeChange; busy: boolean; onConfirm: () => void }) {
  const copy = OPEN_COPY[useLocale()].rhc;
  return <div className="mt-3 rounded-xl border border-amber-300/40 p-3 text-sm" role="status" data-testid="rhc-range-changed">
    <p>{copy.rangeMoved(rangeChanged.toTick, rangeChanged.next.tickLower, rangeChanged.next.tickUpper, rangeChanged.previous.tickLower, rangeChanged.previous.tickUpper)}</p>
    <button type="button" disabled={busy} data-testid="rhc-confirm-new-range" onClick={onConfirm} className="mt-2 underline disabled:opacity-40">{copy.confirmRange}</button>
  </div>;
}

/** In range / below / above for the range about to be opened. */
export function RhcRangeStatus(props: { pool: RhcPoolView; halfWidth: number; tickOverride: number | null; rangeChanged: RhcRangeChange | null; result: OpenFlowResult | null }) {
  const locale = useLocale();
  const side = rhcOpenRangeSide(props);
  if (side === null) return null;
  const status = OPEN_COPY[locale].modal.status(side);
  return status ? <p className="mt-3 text-xs text-smoke" data-testid="rhc-open-range-status" title={OPEN_COPY[locale].modal.statusTitle}>{status}</p> : null;
}
