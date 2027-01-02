"use client";
import "@/lib/engine-host";

import { SOL_INPUT_DISABLED_MESSAGE } from "@/lib/feature-flags";
import { SOL_POOL_NATIVE_INPUT_MESSAGE } from "@/lib/sol-pool-native-input";
import { EMPTY_POOL_PREVIEW, type PoolPreviewParams } from "@/lib/pool-preview-params";
import type { OpenPositionPair } from "./use-open-position-controller";
import { OpenPositionForm } from "./open-position/open-position-form";
import { TokenPicker } from "./token-picker";
import { assetInputNote } from "./raydium-open/raydium-open-model";
import { RaydiumOpenProgressNotes } from "./raydium-open/raydium-open-progress-notes";
import { RaydiumOpenQuoteDetails } from "./raydium-open/raydium-open-quote-details";
import { RaydiumOpenTxStatus } from "./raydium-open/raydium-open-tx-status";
import { useRaydiumOpen } from "./raydium-open/use-raydium-open";

/** Raydium Create-position modal: lays out the shared open form; state lives in useRaydiumOpen, notes in raydium-open/. */
export function OpenPositionModal({
  pair,
  preview = EMPTY_POOL_PREVIEW,
  onClose,
}: {
  pair: OpenPositionPair;
  preview?: PoolPreviewParams;
  onClose: () => void;
}) {
  const state = useRaydiumOpen(pair, preview);
  const { all, copy, controller: c, rangeApr, sameAssetContext, strategy, rangeHint, status } = state;
  const inputNote = assetInputNote(c.inputAssets, pair);

  return (
    <OpenPositionForm
      labelledBy="open-position-title"
      pairLabel={state.pairLabel}
      venueName="Raydium"
      explainer={copy.explainer}
      closeLocked={c.closeLocked}
      onClose={onClose}
      assetSelectId="open-input-asset"
      assetControl={
        <TokenPicker
          id="open-input-asset"
          labelledBy="open-input-asset-label"
          assets={state.pickerAssets}
          selectedAsset={c.selectedAsset ?? undefined}
          metadata={state.metadata}
          disabled={c.inputAssets.length === 0}
          onSelect={c.chooseAsset}
          placeholder={copy.assetPlaceholder}
          unsupportedMints={state.unsupportedMints}
          unsupportedLabel={all.form.notSupportedYet}
        />
      }
      assetNote={inputNote === "sol-input-disabled"
        ? <p className="mt-1 text-xs text-smoke" data-testid="sol-input-disabled-note">{all.reason(SOL_INPUT_DISABLED_MESSAGE)}</p>
        : inputNote === "sol-pool-native-input"
          ? <p className="mt-1 text-xs text-smoke" data-testid="sol-pool-native-input-note">{all.reason(SOL_POOL_NATIVE_INPUT_MESSAGE)}</p>
          : null}
      amount={c.amount}
      onAmountChange={c.changeAmount}
      amountMint={c.inputMint}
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
        quotedRange: state.quotedRange,
        capitalUsd: state.capitalUsd,
        showCustom: true,
        sameAssetContext,
        sameAssetStrategy: strategy.sameAssetStrategy,
        applyStrategy: strategy.applyStrategy,
        historyWindow: strategy.historyWindow,
        onHistoryWindow: strategy.setHistoryWindow,
        windowReady: strategy.windowReady,
        coverageByWidth: strategy.coverageByWidth,
        displayBands: state.displayBands,
        strategyRange: state.strategyRange,
        hourlyClosesNote: state.hourlyClosesNote,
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
      notes={<>
        <RaydiumOpenQuoteDetails pair={pair} state={state} />
        <RaydiumOpenProgressNotes state={state} />
        <RaydiumOpenTxStatus state={state} />
      </>}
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
