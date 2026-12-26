"use client";

import type { ReactNode } from "react";
import { ArrowDown, CircleAlert, LoaderCircle } from "lucide-react";
import { formatAmount } from "@sofinance/engine/amount";
import { shortAddress } from "@/lib/format/address";
import { solscanTxUrl } from "@/lib/format/explorer";
import { formatUsd } from "@/lib/format/usd";
import { typedAmountUsdLabel } from "@/lib/format/token-usd";
import { useLocale } from "@/i18n/locale-context";
import { OPEN_COPY } from "@/lib/open-copy";
import type { DexAddUi } from "@/lib/dex/client";
import { TokenPicker } from "./token-picker";
import type { AddPreviewModel, AddPreviewRow } from "./add-liquidity-preview";
import { AmountQuickPicks } from "./open-position/amount-quick-picks";

const short = shortAddress;

function Row({ title, value, emphasize = false }: { title: string; value: string; emphasize?: boolean }) {
  return <div className="flex items-start justify-between gap-4"><span className="text-smoke">{title}</span><span className={`max-w-[55%] text-right font-medium tabular-nums ${emphasize ? "text-cream" : "text-cream/80"}`}>{value}</span></div>;
}

function PreviewRows({ rows }: { rows: readonly AddPreviewRow[] }) {
  return <>
    {rows.map((row, index) => row.kind === "divider"
      ? <div key={`d-${index}`} className="border-t border-white/10" />
      : <Row key={`${row.title}-${index}`} title={row.title} value={row.value} emphasize={row.emphasize} />)}
  </>;
}

const FIXED_SLIPPAGE_HELP = {
  en: "This swap uses a fixed slippage limit. It cannot be changed here.",
  "zh-hans": "此兑换使用固定的滑点上限，此处不能修改。",
} as const;

type Attempt = { signature: string; positionMint: string } | null;

export function AddLiquiditySection({
  hidden,
  testId,
  description,
  assetOptions,
  selectedAsset,
  metadata,
  busy,
  onSelectAsset,
  unsupportedMints,
  inputUsdPerRawUnit,
  amount,
  onChangeAmount,
  onFillMax,
  inputLabel,
  amountDisabled,
  availableText,
  priceTolerance,
  fixedSlippage,
  walletSplit,
  actionDisabled,
  actionLoading,
  buttonClass,
  buttonLabel,
  onPrimaryAction,
  onReprepare,
  addStatus,
  connected,
  connectionError,
  displayError,
  alertTestId,
  showQuoteRecalculate,
  onRetryCalculation,
  reprepare,
  preview,
  showTransactionCard,
  attempt,
  positionRefLabel,
  visibleAttempt,
  attemptStatus,
  onOpenStatus,
}: {
  hidden: boolean;
  testId?: string;
  description: ReactNode;
  assetOptions: Parameters<typeof TokenPicker>[0]["assets"];
  selectedAsset: Parameters<typeof TokenPicker>[0]["selectedAsset"];
  metadata: Parameters<typeof TokenPicker>[0]["metadata"];
  busy: boolean;
  onSelectAsset: Parameters<typeof TokenPicker>[0]["onSelect"];
  /** Wallet mints this DEX's deposit inputs do not include. Omitted only when every eligible wallet asset can be added. */
  unsupportedMints?: ReadonlySet<string>;
  inputUsdPerRawUnit: number | null | undefined;
  amount: string;
  onChangeAmount: (value: string) => void;
  onFillMax: () => void;
  inputLabel: string;
  amountDisabled: boolean;
  /** Already formatted available balance, or null for an em dash. */
  availableText: string | null;
  /** Editable price tolerance. Absent when the adapter uses a fixed slippage. */
  priceTolerance?: (DexAddUi["priceTolerance"] & { percent: string; onChange: (value: string) => void }) | null;
  /** Fixed swap slippage from the descriptor. Shown in the preview, and as read-only Advanced settings when tolerance is absent. */
  fixedSlippage?: DexAddUi["fixedSwapSlippage"] | null;
  walletSplit?: { backUsd: number; depositUsd: number } | null;
  actionDisabled: boolean;
  actionLoading: boolean;
  buttonClass: string;
  buttonLabel: string;
  onPrimaryAction: () => void;
  /** Failed-send "Try again". Defaults to the primary action. */
  onReprepare?: () => void;
  addStatus: ReactNode;
  connected: boolean;
  connectionError: string;
  displayError: ReactNode;
  alertTestId?: string;
  showQuoteRecalculate: boolean;
  onRetryCalculation: () => void;
  reprepare: boolean;
  preview: AddPreviewModel;
  /** The transaction card. Raydium also opens it once a simulation exists, before a signature. */
  showTransactionCard: boolean;
  attempt: Attempt;
  /** "NFT" or "Position", from the descriptor's cosigner. Null hides the id. */
  positionRefLabel?: string | null;
  visibleAttempt: Attempt;
  attemptStatus: string;
  onOpenStatus?: () => void;
}) {
  const locale = useLocale();
  const unsupportedLabel = OPEN_COPY[locale].form.notSupportedYet;
  const addButton = <>
    {actionLoading
      ? <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin motion-reduce:animate-none" />
      : <ArrowDown aria-hidden="true" className="h-4 w-4" />}
    {buttonLabel}
  </>;
  const inputUsd = amount ? typedAmountUsdLabel(amount, inputUsdPerRawUnit) : null;

  return <>
    <div id="deposit-view" data-testid={testId} hidden={hidden}>
      <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.75fr)]">
        <section className="min-w-0 rounded-[28px] border border-white/12 bg-char p-5 sm:p-8">
          <h2 className="text-lg font-semibold text-cream">Add to existing position</h2>
          <p className="mt-2 text-xs leading-5 text-smoke">{description}</p>
          <span id="asset-label" className="mt-6 block text-xs font-medium uppercase tracking-[0.16em] text-smoke">Asset to add from wallet</span>
          <TokenPicker assets={assetOptions} selectedAsset={selectedAsset} metadata={metadata} disabled={!assetOptions.length || busy} onSelect={onSelectAsset} inputUsdPerRawUnit={inputUsdPerRawUnit} unsupportedMints={unsupportedMints} unsupportedLabel={unsupportedLabel} />
          <label htmlFor="amount" className="mt-7 block text-xs font-medium uppercase tracking-[0.16em] text-smoke">Input limit</label>
          <div className="mt-2 flex items-center gap-2 rounded-2xl border border-white/20 bg-white/[0.06] px-4 py-3 focus-within:border-white/40">
            <input id="amount" disabled={amountDisabled} inputMode="decimal" placeholder="0.00" value={amount} onChange={(event) => onChangeAmount(event.target.value)} className="min-w-0 flex-1 bg-transparent text-3xl font-semibold text-cream outline-none placeholder:text-smoke/50" />
            <span className="text-sm font-semibold text-cream/80">{inputLabel}</span>
          </div>
          {inputUsd ? <div className="mt-2 text-center text-sm text-smoke/70">{inputUsd}</div> : null}
          <AmountQuickPicks mint={selectedAsset?.mint} amount={amount} disabled={amountDisabled} onPick={onChangeAmount} ariaLabel={OPEN_COPY[locale].form.quickPicks} />
          <div className="mt-3 flex items-center justify-between text-xs text-smoke">
            <span>Available for input balance: {availableText ? `${availableText} ${inputLabel}` : "—"}</span>
            <button type="button" className="font-semibold text-cream/80 hover:text-cream disabled:opacity-40" onClick={onFillMax} disabled={amountDisabled}>MAX</button>
          </div>
          {priceTolerance ? <details className="mt-5 text-xs text-smoke">
            <summary className="cursor-pointer font-semibold">Advanced settings · Price tolerance {priceTolerance.percent}%</summary>
            <div className="mt-3 flex items-center justify-between gap-4 rounded-2xl border border-white/10 bg-white/[0.06] px-4 py-3">
              <div>
                <label htmlFor="tolerance" className="text-sm font-medium text-cream/80">{priceTolerance.label}</label>
                <p className="mt-1 text-xs leading-5 text-smoke">{priceTolerance.help}</p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <input id="tolerance" disabled={busy} type="number" inputMode="decimal" min={priceTolerance.minPercent} max={priceTolerance.maxPercent} step={priceTolerance.stepPercent} value={priceTolerance.percent} onChange={(event) => priceTolerance.onChange(event.target.value)} className="w-16 rounded-lg border border-white/20 bg-white/10 px-2 py-1.5 text-right text-base sm:text-sm font-semibold text-cream outline-none focus:border-white/40" />
                <span className="text-sm text-cream/80">%</span>
              </div>
            </div>
          </details> : fixedSlippage ? <details className="mt-5 text-xs text-smoke">
            <summary className="cursor-pointer font-semibold">Advanced settings · {fixedSlippage.title} {fixedSlippage.value}</summary>
            <p className="mt-3 rounded-2xl border border-white/10 bg-white/[0.06] px-4 py-3 text-xs leading-5 text-smoke">{FIXED_SLIPPAGE_HELP[locale]}</p>
          </details> : null}
          <p className="mt-5 text-xs leading-5 text-smoke">Preview updates after entering an amount. Add liquidity runs the final checks before wallet confirmation.</p>
          {walletSplit ? <p data-testid="add-wallet-preview-note" className="mt-4 rounded-2xl border border-white/10 bg-white/[0.03] p-3 text-xs leading-5 text-cream/80">
            Your wallet preview will show only about {formatUsd(walletSplit.backUsd)} of tokens coming back. The other ~{formatUsd(walletSplit.depositUsd)} goes into this position.
          </p> : null}
          <div className="mt-6">
            <button className={buttonClass} disabled={actionDisabled} aria-busy={actionLoading} onClick={onPrimaryAction}>{addButton}</button>
          </div>
          {connected && <div role="status" className="mt-3 min-h-5 text-xs text-smoke">{addStatus}</div>}
          {connectionError && <div role="alert" className="mt-4 flex gap-2 rounded-2xl border border-white/20 bg-white/[0.04] p-3 text-sm text-cream/80"><CircleAlert className="mt-0.5 h-4 w-4 shrink-0" />{connectionError}</div>}
          {displayError && <div role="alert" data-testid={alertTestId} className="mt-4 flex gap-2 rounded-2xl border border-white/20 bg-white/[0.04] p-3 text-sm text-cream/80">
            <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <span className="flex-1">{displayError}</span>
            {showQuoteRecalculate && <button type="button" onClick={onRetryCalculation} data-testid="add-recalculate" className="shrink-0 font-semibold underline">Recalculate</button>}
            {reprepare && !showQuoteRecalculate && <button type="button" onClick={onReprepare ?? onPrimaryAction} disabled={actionDisabled} data-testid="add-reprepare" className="shrink-0 font-semibold underline disabled:opacity-40">{actionDisabled ? "Getting a fresh quote…" : "Try again"}</button>}
          </div>}
        </section>

        <aside className="min-w-0 space-y-3">
          <section className="rounded-[28px] border border-white/12 bg-char p-5 sm:p-7">
            <h2 className="text-lg font-semibold text-cream">Add liquidity preview</h2>
            <p className="mt-2 text-xs leading-5 text-smoke">
              {preview.status === "estimating"
                ? <span role="status" className="inline-flex items-center gap-2 text-cream/80"><LoaderCircle className="h-3.5 w-3.5 animate-spin" />Estimating liquidity…</span>
                : preview.status}
            </p>
            {preview.rows ? <>
              {preview.costNote ? <p className="mt-2 text-xs leading-5 text-smoke/70">{preview.costNote}</p> : null}
              <div className="mt-7 space-y-4 text-sm">
                <PreviewRows rows={preview.rows} />
              </div>
              {preview.footnote ? <p className="mt-6 rounded-2xl border border-white/10 bg-white/[0.03] p-3 text-xs leading-5 text-smoke">{preview.footnote}</p> : null}
            </> : null}
          </section>
          {showTransactionCard && <section className="rounded-[28px] border border-white/12 bg-char p-5">
            <h2 className="font-semibold text-cream">Add liquidity transaction</h2>
            <p role="status" className="mt-2 text-xs leading-5 text-smoke">{attemptStatus ? `Transaction status: ${attemptStatus}` : addStatus}</p>
            {attempt && <p className="mt-3 text-xs text-cream/80"><a href={solscanTxUrl(attempt.signature)} target="_blank" rel="noreferrer" className="underline">View transaction {short(attempt.signature)}</a>{positionRefLabel ? ` · ${positionRefLabel} ${short(attempt.positionMint)}` : null}</p>}
          </section>}
          {visibleAttempt && onOpenStatus && <button type="button" onClick={onOpenStatus} className="w-full rounded-full bg-lemon px-5 py-3 text-sm font-semibold text-ink transition-colors hover:bg-[#fff27f]/80 transition-colors hover:bg-white/[0.04]">View transaction status and tx hash</button>}
        </aside>
      </div>
    </div>
  </>;
}

/** Full-precision balance for the MAX control and the available line. */
export function addAvailableText(balance: string, decimals: number): string {
  return formatAmount(balance, decimals, decimals);
}
