"use client";

import type { RhcPoolView } from "@/lib/dex/evm-client";
import { OPEN_COPY } from "@/lib/open-copy";
import { useLocale } from "@/i18n/locale-context";
import { RhcUniv4PositionsPanel } from "./rhc-univ4-positions-panel";
import { OpenPositionFormFields, RhcRangeButtons } from "./open-position/open-position-form";
import { rhcOpenAssets, rhcOpenStepView, rhcOpenSubmitDisabled } from "./rhc-open/rhc-open-model";
import { RhcPendingAttempt, RhcRangeChangedNotice, RhcRangeStatus, RhcWalletSummary } from "./rhc-open/rhc-open-notices";
import { OpenPreview } from "./rhc-open/rhc-open-preview";
import { StepList } from "./rhc-open/rhc-open-step-list";
import { RhcTxStatus } from "./rhc-open/rhc-tx-status";
import { useRhcOpenPanel, type RhcOpenPanelOptions } from "./rhc-open/use-rhc-open-panel";

/**
 * Robinhood Chain (4663) Uniswap v4 open-position flow (design §6 PR5), behind `RHC_UNIV4_TRADING_ENABLED`.
 * Connect + chain switch are live; approve / sign / execute are wired through `guardedWalletRequest` and stay
 * disabled wherever `RHC_UNIV4_WALLET_SIGNING_ENABLED` is off. Flow: prepare → (approve) → Permit2 signature
 * → server `finalize` (re-quote + simulate) → client guards (4663, pinned UR, sender, value 0) → `execute` → receipt.
 *
 * Layout only: state and commands live in `rhc-open/use-rhc-open-panel` + `rhc-open/rhc-open-actions`,
 * pure derivations in `rhc-open/rhc-open-model`, view pieces next to them.
 */

export type { RhcPoolView };
export type { RhcWallet } from "./rhc-open/rhc-open-model";

export function RhcUniv4OpenPanel({ showPositions = true, ...options }: RhcOpenPanelOptions & {
  /** False when the page lists Robinhood Chain positions elsewhere (`/app` My positions). */
  showPositions?: boolean;
}) {
  const locale = useLocale();
  const copy = OPEN_COPY[locale].rhc;
  const panel = useRhcOpenPanel(options);
  if (!panel) return <p className="mt-6 text-sm text-smoke">Pool data is unavailable right now.</p>;
  const { pool, wallet, error, busy, walletChanged, side, amount, halfWidth, tickOverride, rangeChanged, result, step, exec, sent,
    balances, positionsKey, history, hasPending, actions } = panel;
  const { signingEnabled, receiptPoll } = options;
  const { needsApproval, current } = rhcOpenStepView({ result, step, busy, hasPending, walletChanged });

  return <div aria-label={copy.panelAria}>
    <OpenPositionFormFields
      assets={rhcOpenAssets(pool, balances)}
      assetId={String(side)}
      onAssetChange={(id) => actions.selectAsset(id)}
      amount={amount}
      onAmountChange={(value) => actions.changeAmount(value)}
      onFillMax={() => actions.fillMax()}
      rangeSlot={<RhcRangeButtons halfWidth={halfWidth} onChange={(ticks) => actions.changeRange(ticks)} disabled={busy} />}
      notes={<>
        {wallet && !walletChanged ? <RhcWalletSummary wallet={wallet} pool={pool} balances={balances} /> : null}
        {pool.status !== "listed" ? <p role="alert" className="mt-3 text-sm text-red-200">{copy.delisted}</p> : null}
        {hasPending ? <RhcPendingAttempt history={history} busy={busy} onRecheck={() => void actions.recheck()} /> : null}
        {rangeChanged ? <RhcRangeChangedNotice rangeChanged={rangeChanged} busy={busy} onConfirm={() => actions.confirmRange(rangeChanged.toTick)} /> : null}
        <RhcRangeStatus pool={pool} halfWidth={halfWidth} tickOverride={tickOverride} rangeChanged={rangeChanged} result={result} />
        {error ? <p role="alert" className="mt-3 text-sm text-red-200">{OPEN_COPY[locale].reason(error)}</p> : null}
        {result ? <OpenPreview result={exec ?? result} pool={pool} /> : null}
        {result && result.state !== "failed" ? <StepList needsApproval={needsApproval} current={current} signingEnabled={signingEnabled} onStep={actions.runStep} /> : null}
        {sent && !history.attempt?.hash ? <RhcTxStatus sent={sent} /> : null}
        {showPositions ? <RhcUniv4PositionsPanel wallet={wallet} signingEnabled={signingEnabled} refreshKey={positionsKey} onChanged={() => void actions.refreshBalances()} receiptPoll={receiptPoll} /> : null}
      </>}
      connected={Boolean(wallet && !walletChanged)}
      onConnect={() => { void actions.connect(); }}
      submitLabel={copy.preview}
      onSubmit={() => { void actions.preview(); }}
      submitDisabled={rhcOpenSubmitDisabled({ wallet, busy, hasPending, walletChanged, pool, rangeChanged })}
      submitBusy={busy}
    />
  </div>;
}
