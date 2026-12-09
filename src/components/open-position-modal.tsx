"use client";
import "@/lib/engine-host";

import { useEffect, useId, useMemo, useState } from "react";
import { useSameAssetStrategy } from "@/lib/range-apr/use-same-asset-strategy";
import { formatSolCost } from "@/lib/sol-cost";
import { useSolUsdcPrice } from "./use-sol-usdc-price";
import { formatAmount } from "@sofinance/engine/amount";
import { formatPositionPriceRange, balanceSymbol, sentenceBalanceLabel, tokenSymbol } from "@/lib/position-label";
import { ChevronDown, Info, RefreshCw } from "lucide-react";
import { useOpenPositionController, type OpenPositionPair } from "./use-open-position-controller";
import { smallAmountNarrowRangeHint } from "@/lib/open-range-hint";
import { usePoolRangeApr } from "./range-apr/use-pool-range-apr";
import { OpenPositionForm } from "./open-position/open-position-form";
import { assetMetadata, TokenPicker } from "./token-picker";
import { useTokenMetadata } from "./use-token-metadata";
import { NATIVE_SOL_MINT, USDC_MINT, USDT_MINT } from "@sofinance/engine/ids";
import type { TokenMetadata } from "@sofinance/engine/token-metadata";
import type { WalletAsset } from "@sofinance/engine/wallet-types";
import { withCuratedTokenNames } from "@/lib/curated-token-names";
import { SOL_INPUT_DISABLED_MESSAGE } from "@/lib/feature-flags";
import { isSolInputBlocked } from "@/lib/sol-input-policy";
import { isNativeSolDisabledForPool, SOL_POOL_NATIVE_INPUT_MESSAGE } from "@/lib/sol-pool-native-input";
import { solSwapReceiptLabel } from "@/components/transactions/open/use-open-submission";
import { SOL_SWAP_RECEIPT_TTL_MS } from "@/components/transactions/open/sol-swap-receipt-store";
import { depositUsd } from "@/lib/range-apr/size-aware";
import { useDebouncedValue } from "./use-debounced-value";
import { poolPairLabel } from "@/lib/pool-names";
import { openPositionStatusCopy } from "@/lib/status-copy";
import { shortAddress } from "@/lib/format/address";
import { solscanTxUrl } from "@/lib/format/explorer";
import { formatUtcTime } from "@/lib/format/datetime";
import { OPEN_COPY } from "@/lib/open-copy";
import { useLocale } from "@/i18n/locale-context";
import { readSameAssetContext } from "@/lib/range-apr/same-asset-detection";
import { useHourlyCloses } from "@/lib/range-apr/use-hourly-closes";
import { matchWrapPairShape } from "@/lib/rwa-pairing";

type FieldName = "Token A" | "Token B" | "Aligned range" | "Status" | "Quote validity" | "Total cost" | "Refundable rent (NFT)"
  | "Wallet token account rent" | "Non-refundable rent" | "Network fee (est.)" | "Wallet SOL" | "Protocol fee";

function FieldLabel({ label, help }: { label: FieldName; help?: string }) {
  const copy = OPEN_COPY[useLocale()].raydium;
  const id = useId();
  const [open, setOpen] = useState(false);
  return (
    <dt className="relative flex items-center gap-1.5 text-smoke">
      {copy.field(label)}
      <button type="button" aria-label={OPEN_COPY[useLocale()].picker.about(copy.field(label))} aria-describedby={open ? id : undefined}
        onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}
        onKeyDown={(event) => { if (event.key === "Escape") setOpen(false); }}
        className="inline-flex shrink-0 rounded text-smoke hover:text-cream/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cream/70">
        <Info size={24} strokeWidth={2} className="preview-icon h-3.5 w-3.5" aria-hidden="true" />
      </button>
      {open && <span id={id} role="tooltip" className="pointer-events-none absolute left-0 top-full z-20 mt-1 w-64 max-w-[75vw] rounded-lg border border-white/20 bg-char px-3 py-2 text-left text-xs font-normal leading-5 text-cream/90 shadow-xl">
        {help ?? copy.help(label)}
      </span>}
    </dt>
  );
}

/**
 * Quote warnings shown under the cost details: one-time rent notes only. The quote's generic Token-2022 and
 * freeze-authority notes (true for every xStock pool) are not shown; a pool asset that is actually paused, frozen
 * or charges a transfer fee still fails the quote with its blocking error.
 */
/** Known symbols so the shared picker can label SOL, USDC, USDT, and the pool tokens before Jupiter metadata arrives. */
function openPickerMetadata(
  pair: OpenPositionPair,
  assets: readonly WalletAsset[],
  remote: Record<string, TokenMetadata>,
): Record<string, TokenMetadata> {
  const next: Record<string, TokenMetadata> = { ...remote };
  for (const asset of assets) {
    if (assetMetadata(asset, next)) continue;
    const poolSymbol = asset.mint === pair.mintA ? pair.symbolA : asset.mint === pair.mintB ? pair.symbolB : null;
    const symbol = poolSymbol ?? tokenSymbol(asset.mint);
    if (!poolSymbol && symbol === shortAddress(asset.mint)) continue;
    next[asset.mint] = {
      mint: asset.mint,
      symbol,
      name: asset.kind === "native" ? "Solana" : asset.mint === USDT_MINT ? "Tether USD" : asset.mint === USDC_MINT ? "USD Coin" : symbol,
      icon: null,
      isVerified: false,
      decimals: asset.decimals,
      tokenProgram: asset.tokenProgram,
    };
  }
  // Same-symbol tokens (Wormhole WBTC vs BitGo WBTC) are told apart by mint: the curated name wins over any indexed name.
  return withCuratedTokenNames(next);
}

function isDetailWarning(warning: string) {
  return warning.startsWith("This tick range has no protocol position yet") ||
    warning.startsWith("This range initializes tick array(s)");
}

export function OpenPositionModal({
  pair,
  onClose,
}: {
  pair: OpenPositionPair;
  onClose: () => void;
}) {
  const locale = useLocale();
  const all = OPEN_COPY[locale];
  const copy = all.raydium;
  const c = useOpenPositionController(pair);
  const solUsdcRate = useSolUsdcPrice();
  const rangeApr = usePoolRangeApr(pair.poolAddress);
  
  // Detect same-asset pairs from the range-APR UI price (`pool.currentPrice`). `model.currentSqrt` is a float, not a Q64.64 integer.
  const sameAssetContext = useMemo(() => {
    if (rangeApr.status !== "ready" || !rangeApr.data.pool) return null;
    return readSameAssetContext(
      { symbolA: pair.symbolA, symbolB: pair.symbolB, multiplierA: pair.multiplierA, multiplierB: pair.multiplierB },
      rangeApr.data,
    );
  }, [pair.symbolA, pair.symbolB, pair.multiplierA, pair.multiplierB, rangeApr]);
  const sameAssetPair = matchWrapPairShape(pair.symbolA, pair.symbolB).matched;
  const hourlyCloses = useHourlyCloses(sameAssetPair ? pair.poolAddress : null, pair.mintA, pair.mintB, sameAssetPair);
  const strategy = useSameAssetStrategy(sameAssetContext, c.rangePreset, c.setMinPrice, c.setMaxPrice, c.changeCenterOnParity, hourlyCloses);
  const { rangePreset, setBandTicks } = c;
  useEffect(() => {
    if (rangePreset === "custom" || !strategy.range) {
      setBandTicks(null);
      return;
    }
    setBandTicks({ tickLower: strategy.range.tickLower, tickUpper: strategy.range.tickUpper });
  }, [rangePreset, setBandTicks, strategy.range]);
  const displayBands = strategy.historicalBands
    ? Object.fromEntries((["micro", "tight", "standard", "wide"] as const).map((width) => {
      const band = strategy.historicalBands![width];
      return [width, { priceLower: band.priceLower, priceUpper: band.priceUpper, tickLower: band.tickLower, tickUpper: band.tickUpper }];
    }))
    : null;
  const strategyRange = strategy.range && c.rangePreset !== "custom"
    ? { tickLower: strategy.range.tickLower, tickUpper: strategy.range.tickUpper }
    : null;
  // Rank ranges for the amount being typed. Re-pricing is local (the payload carries the model), and the
  // value is debounced so the Best button does not flicker on every keystroke.
  const typedAmount = Number(c.amount);
  const liveCapitalUsd = depositUsd({
    amount: c.amount.trim() && Number.isFinite(typedAmount) ? typedAmount : null,
    inputMint: c.inputMint, inputKind: c.inputKind, usdcMint: USDC_MINT, wsolMint: NATIVE_SOL_MINT, solUsd: solUsdcRate,
    mintA: pair.mintA, mintB: pair.mintB, payload: rangeApr.status === "ready" ? rangeApr.data : null,
  });
  const capitalUsd = useDebouncedValue(liveCapitalUsd === null ? null : Math.round(liveCapitalUsd * 100) / 100, 400);
  const rangeHint = smallAmountNarrowRangeHint(liveCapitalUsd, c.rangePreset);
  const lamports = (value: string | number | bigint) => formatSolCost(value, solUsdcRate);
  const quote = c.quote;
  // Price the exact ticks a live quote for the current selection would sign; otherwise the preset / typed band.
  const quotedRange = quote && quote.rangePreset === c.rangePreset
    ? { tickLower: quote.tickLower, tickUpper: quote.tickUpper } : null;
  const totalCostPercent = quote && BigInt(quote.requested) > 0n
    ? (Number(quote.roundtripCostInput) / Number(quote.requested) * 100).toFixed(2)
    : null;
  const inputSymbol = quote
    ? balanceSymbol(
        quote.inputMint,
        quote.inputKind,
        tokenSymbol(quote.inputMint, undefined, quote.inputMint === pair.mintA ? pair.symbolA : quote.inputMint === pair.mintB ? pair.symbolB : undefined),
      )
    : "SOL";
  const totalCostHelp = copy.totalCostHelp(totalCostPercent ?? "—", sentenceBalanceLabel(inputSymbol));
  const detailWarnings = quote?.warnings.filter(isDetailWarning) ?? [];
  const upfrontCost = quote ? BigInt(quote.rent.refundableLamports) + BigInt(quote.rent.nonRefundableLamports)
    + BigInt(quote.rent.walletTokenAccountLamports ?? "0") + BigInt(quote.networkFeeLamportsEstimate) : 0n;

  const status = all.reason(openPositionStatusCopy({
    submitStage: c.submitStage,
    openStep: c.openStep,
    quoteLoading: c.quoteLoading,
    hasQuote: Boolean(quote),
    actionBlockedReason: c.actionBlockedReason,
  }));

  const pairLabel = poolPairLabel({ pairLabel: `${pair.wrappedSymbol}/${pair.plainSymbol}` });
  const remoteMetadata = useTokenMetadata(c.inputAssets.map((asset) => asset.mint));
  const metadata = useMemo(() => openPickerMetadata(pair, c.inputAssets, remoteMetadata), [pair, c.inputAssets, remoteMetadata]);
  const unsupportedMints = useMemo(
    () => new Set(c.inputAssets.filter((asset) => !asset.supported).map((asset) => asset.mint)),
    [c.inputAssets],
  );
  const pickerAssets = useMemo(
    () => c.inputAssets.map((asset) => (asset.reason ? { ...asset, reason: all.reason(asset.reason) } : asset)),
    [c.inputAssets, all],
  );

  const notes = <>
        {quote && (
          <div className="mt-4 rounded-2xl border border-white/10 bg-white/[0.04] p-3 text-xs text-cream/80">
            <dl className="space-y-2">
              <div className="flex justify-between gap-3"><FieldLabel label="Token A" /><dd>{formatAmount(quote.minOutA, quote.decimalsA)} {tokenSymbol(quote.mintA, undefined, quote.symbolA ?? pair.symbolA)}</dd></div>
              <div className="flex justify-between gap-3"><FieldLabel label="Token B" /><dd>{formatAmount(quote.minOutB, quote.decimalsB)} {tokenSymbol(quote.mintB, undefined, quote.symbolB ?? pair.symbolB)}</dd></div>
              <div className="flex justify-between gap-3"><FieldLabel label="Aligned range" /><dd>{formatPositionPriceRange(quote)}</dd></div>
              <div className="flex justify-between gap-3"><FieldLabel label="Status" /><dd>{all.modal.rangeStatus(quote.rangeSide) ?? "—"}</dd></div>
              <div className="flex justify-between gap-3"><FieldLabel label="Total cost" help={totalCostHelp} /><dd>{totalCostPercent === null ? "—" : `~${totalCostPercent}%`}</dd></div>
            </dl>
            <details className="group mt-3 border-t border-white/12 pt-3">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded text-smoke focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cream/70 [&::-webkit-details-marker]:hidden">
                <span>{copy.feesDetails}</span>
                <span className="inline-flex items-center gap-2 text-cream/80">
                  <span>{copy.upfront(lamports(upfrontCost))}</span>
                  <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" aria-hidden="true" />
                </span>
              </summary>
              <dl className="mt-3 space-y-2">
                <div className="flex justify-between gap-3"><FieldLabel label="Quote validity" /><dd>{c.fresh ? copy.secondsLeft(Math.max(0, Math.ceil((quote.expiresAt - c.now) / 1000))) : copy.expired}</dd></div>
                <div className="flex justify-between gap-3"><FieldLabel label="Refundable rent (NFT)" /><dd>{lamports(quote.rent.refundableLamports)}</dd></div>
                {BigInt(quote.rent.walletTokenAccountLamports ?? "0") > 0n && <div className="flex justify-between gap-3"><FieldLabel label="Wallet token account rent" /><dd>{lamports(quote.rent.walletTokenAccountLamports!)}</dd></div>}
                <div className="flex justify-between gap-3"><FieldLabel label="Non-refundable rent" /><dd>{lamports(quote.rent.nonRefundableLamports)}</dd></div>
                <div className="flex justify-between gap-3"><FieldLabel label="Network fee (est.)" /><dd>{lamports(quote.networkFeeLamportsEstimate)}</dd></div>
                <div className="flex justify-between gap-3"><FieldLabel label="Wallet SOL" /><dd>{lamports(quote.solLamports)}</dd></div>
                {quote.feeBps > 0 && <div className="flex justify-between gap-3"><FieldLabel label="Protocol fee" /><dd>{formatAmount(quote.feeAmount, quote.inputDecimals)} {inputSymbol}</dd></div>}
              </dl>
              <p className="mt-3 text-xs leading-5 text-smoke">{copy.upfrontNote}</p>
              {detailWarnings.map(warning => <p key={warning} className="mt-2 text-xs leading-5 text-smoke">{all.reason(warning)}</p>)}
            </details>
          </div>
        )}
        {c.quoteLoading && (
          <div role="status" className="mt-2 flex items-center gap-2 text-xs leading-5 text-smoke">
            <RefreshCw size={24} strokeWidth={2} className="preview-icon h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
            <span>{copy.fetching}</span>
          </div>
        )}

        {c.solTwoStep && !c.pendingSwap && c.submitStage !== "confirmed" && (
          <p className="mt-3 text-xs leading-5 text-smoke">{copy.solTwoStep}</p>
        )}
        {c.pendingSwap && !c.busy && c.submitStage !== "confirmed" && (
          <div role="status" data-testid="pending-sol-swap" className="mt-3 space-y-2 rounded-2xl border border-white/12 p-3 text-xs leading-5 text-cream/90">
            <p>{copy.pendingSwap(solSwapReceiptLabel(c.pendingSwap))}</p>
            <p className="text-smoke">{copy.pendingSwapNote(formatUtcTime(c.pendingSwap.landedAt + SOL_SWAP_RECEIPT_TTL_MS))}</p>
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" onClick={() => void c.signAndSend()} disabled={c.actionDisabled}
                className="rounded-full bg-lemon px-3 py-1.5 font-semibold text-ink disabled:cursor-not-allowed disabled:opacity-40">
                {copy.continue2}
              </button>
              <button type="button" onClick={c.dismissPendingSwap} className="text-cream/80 underline">
                {copy.dismiss}
              </button>
              <a className="underline" href={solscanTxUrl(c.pendingSwap.signature)} target="_blank" rel="noreferrer">{copy.viewSwap}</a>
            </div>
          </div>
        )}

        {(c.quoteError || c.error || c.reprepare) && (
          <div className="mt-3 space-y-2 text-xs leading-5 text-smoke">
            {c.quoteError && <p role="alert" className="text-coral">{all.reason(c.quoteError)}</p>}
            {c.error && <p role="alert" className="text-coral">{all.reason(c.error)}</p>}
            {c.reprepare && (
              <button type="button" onClick={() => void c.signAndSend()} disabled={c.actionDisabled} data-testid="open-reprepare"
                className="rounded-full bg-lemon px-3 py-1.5 text-xs font-semibold text-ink disabled:cursor-not-allowed disabled:opacity-40">
                {c.actionDisabled && !c.busy ? copy.freshQuote : copy.tryAgain}
              </button>
            )}
          </div>
        )}
        {c.closeLocked && <p className="mt-3 text-[11px] leading-5 text-smoke" role="status">{copy.keepOpen}</p>}

        {c.canRefreshQuote && (c.quoteError || (quote && !c.fresh)) && (
          <button type="button" onClick={c.refreshQuote} disabled={c.quoteLoading}
            className="mt-2 rounded-full border border-white/20 px-3 py-2 text-xs text-cream/80 disabled:opacity-40">
            {copy.refresh}
          </button>
        )}

        {c.signature && c.submitStage !== "confirmed" && <div className="mt-3 space-y-2 text-sm" role="status">
          <p>{status}</p>
          <a className="block text-cream/90 underline" href={solscanTxUrl(c.signature)} target="_blank" rel="noreferrer">{copy.viewOriginal}</a>
          {c.retryConfirmation && <button type="button" onClick={c.retryConfirmation} className="text-cream/90 underline">{copy.checkStatus}</button>}
        </div>}
        {c.unconfirmedSwap && (
          <div className="mt-4 rounded-xl border border-amber-300/40 p-3 text-sm text-cream" role="status">
            <p>{copy.unconfirmedSwap}</p>
            <a className="block underline" href={solscanTxUrl(c.unconfirmedSwap.signature)} target="_blank" rel="noreferrer">{copy.viewOriginalSwap}</a>
            <button type="button" className="mt-2 underline disabled:opacity-40" disabled={c.busy || c.checkingSwap || !c.connected}
              onClick={() => void c.recheckSwap()}>{c.checkingSwap ? copy.checkingSwap : copy.recheckSwap}</button>
          </div>
        )}
        {c.submitStage === "confirmed" ? (
          <div className="mt-3 space-y-2 text-sm">
            <p role="status" className="text-mint">{copy.opened}</p>
            <a className="block text-cream/90 underline" href={solscanTxUrl(c.signature)} target="_blank" rel="noreferrer">
              {copy.solscan}
            </a>
            {/* Plain link on purpose (unchanged since before the [locale] move); the lint rule now sees /[locale]/app. */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a className="block text-cream/90 underline" href="/app/portfolio">
              {copy.openInPositions(c.positionMint ? ` (${shortAddress(c.positionMint)})` : "")}
            </a>
            <button type="button" onClick={c.createAnother} className="text-cream/90 underline">{copy.createAnother}</button>
          </div>
        ) : null}
  </>;

  return (
    <OpenPositionForm
      labelledBy="open-position-title"
      pairLabel={pairLabel}
      venueName="Raydium"
      explainer={copy.explainer}
      closeLocked={c.closeLocked}
      onClose={onClose}
      assetSelectId="open-input-asset"
      assetControl={
        <TokenPicker
          id="open-input-asset"
          labelledBy="open-input-asset-label"
          assets={pickerAssets}
          selectedAsset={c.selectedAsset ?? undefined}
          metadata={metadata}
          disabled={c.inputAssets.length === 0}
          onSelect={c.chooseAsset}
          placeholder={copy.assetPlaceholder}
          unsupportedMints={unsupportedMints}
          unsupportedLabel={all.form.notSupportedYet}
        />
      }
      assetNote={c.inputAssets.some((asset) => isSolInputBlocked(asset.kind))
        ? <p className="mt-1 text-xs text-smoke" data-testid="sol-input-disabled-note">{all.reason(SOL_INPUT_DISABLED_MESSAGE)}</p>
        : c.inputAssets.some((asset) => isNativeSolDisabledForPool(asset.kind, pair))
          ? <p className="mt-1 text-xs text-smoke" data-testid="sol-pool-native-input-note">{all.reason(SOL_POOL_NATIVE_INPUT_MESSAGE)}</p>
          : null}
      amount={c.amount}
      onAmountChange={c.changeAmount}
      onFillMax={c.fillMax}
      range={{
        presets: c.presets,
        selected: c.rangePreset,
        onSelect: c.choosePreset,
        minPrice: c.minPrice,
        maxPrice: c.maxPrice,
        onMinPrice: c.setMinPrice,
        onMaxPrice: c.setMaxPrice,
        apr: rangeApr,
        quotedRange,
        capitalUsd,
        showCustom: true,
        sameAssetContext,
        sameAssetStrategy: strategy.sameAssetStrategy,
        applyStrategy: strategy.applyStrategy,
        historyWindow: strategy.historyWindow,
        onHistoryWindow: strategy.setHistoryWindow,
        windowReady: strategy.windowReady,
        coverageByWidth: strategy.coverageByWidth,
        displayBands,
        strategyRange,
      }}
      parityCenter={{
        checked: sameAssetContext ? strategy.centerOnFair : c.centerOnParity,
        onChange: sameAssetContext
          ? (checked) => strategy.applyStrategy(checked ? "fair-centered" : "market-centered")
          : c.changeCenterOnParity,
        disabled: c.busy || c.rangePreset === "custom",
        mintA: pair.mintA,
        mintB: pair.mintB,
      }}
      rangeHint={rangeHint ? (
        <p data-testid="small-amount-narrow-range-hint" className="mt-2 text-xs leading-5 text-smoke">{all.reason(rangeHint)}</p>
      ) : null}
      notes={notes}
      connected={c.connected}
      onConnect={c.connect}
      submitLabel={copy.submit(Boolean(c.pendingSwap), Boolean(c.solTwoStep))}
      onSubmit={() => { void c.signAndSend(); }}
      submitDisabled={c.actionDisabled}
      submitTitle={c.actionBlockedReason ? all.reason(c.actionBlockedReason) : undefined}
      submitBusy={c.busy}
      submitBusyLabel={status}
      hideSubmit={c.submitStage === "confirmed"}
    />
  );
}
