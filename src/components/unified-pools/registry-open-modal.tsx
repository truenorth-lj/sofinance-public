"use client";

/**
 * Open a new position on a DEX served through the registry (PR10; DESIGN.md §8.y), from the unified pools panel.
 * Everything comes from the descriptor: deposit inputs, the per-position range cap (`meta.maxRangeUnitsPerPosition`),
 * the rent model, the open fee rule and the number of steps. No layer here knows which DEX the pool belongs to.
 *
 * Flow: pick a token (the pool's two or the descriptor's extra inputs; never native SOL) → amount → a preset range
 * (wider than the cap: shown as "not available to open yet") → POST /api/dex/[dex]/quote-open (rent, fee, blocked
 * reason) → each step through `dexTxAdapter("open")` + `useTxPipeline().runSteps`: loading → success / failure with a
 * Solscan link → balances refresh (the pipeline's notice asks every panel to re-read).
 *
 * The pieces live in ./registry-open/: the pure view model (registry-open-model, same-asset-bands), the state hooks
 * (use-registry-open, use-same-asset-range, use-open-quote, use-wallet-balances), the quote client and the notes view.
 */
import { OPEN_RANGE_UI_PRESETS } from "@sofinance/engine/open-range-presets";
import type { DexDescriptor, OpenRanges } from "@/lib/dex/client";
import type { PoolRangeAprPayload } from "@/lib/range-apr/types";
import { EMPTY_POOL_PREVIEW, type PoolPreviewParams } from "@/lib/pool-preview-params";
import type { UnifiedPool } from "@/lib/unified-pools/model";
import { OpenPositionForm } from "../open-position/open-position-form";
import { RegistryOpenNotes } from "./registry-open/registry-open-notes";
import { useRegistryOpen } from "./registry-open/use-registry-open";

type RegistryOpenModalProps = {
  pool: UnifiedPool;
  descriptor: DexDescriptor;
  /** The server's preset ranges (POST /api/dex/[dex]/open-ranges); null while they load, an Error when they could not be worked out. */
  ranges: OpenRanges | Error | null;
  /** Optional APR estimates for those ranges; null / Error → every preset reads APR_UNAVAILABLE and opening still works. */
  apr?: PoolRangeAprPayload | Error | null;
  preview?: PoolPreviewParams;
  onClose: () => void;
};

export function RegistryOpenModal({ pool, descriptor, ranges, apr = null, preview = EMPTY_POOL_PREVIEW, onClose }: RegistryOpenModalProps) {
  const state = useRegistryOpen({ pool, descriptor, ranges, apr, preview });
  const { copy, connected, connect, tx, token, sameAsset, quoted, unavailable, stepText } = state;
  const { sameAssetContext, strategy, displayBands } = sameAsset;

  return <div data-testid="registry-open-modal">
    <OpenPositionForm
      labelledBy="registry-open-heading"
      pairLabel={pool.pairLabel}
      venueName={descriptor.displayName}
      explainer={copy.modal.explainer}
      closeLocked={tx.closeLocked}
      onClose={onClose}
      assets={state.assets}
      assetId={token?.id ?? ""}
      onAssetChange={state.selectToken}
      assetSelectId="registry-open-token"
      assetDisabled={tx.locked}
      assetNote={state.solRefused ? <p data-testid="registry-open-sol" className="mt-2 text-xs text-smoke">{copy.modal.solRefused}</p> : null}
      amount={state.amount}
      onAmountChange={state.setAmount}
      amountInputId="registry-open-amount"
      amountMint={token?.id}
      amountDisabled={tx.locked}
      amountProblem={state.problem ? <p role="alert" className="mt-2 text-xs text-cream/80">{state.problem}</p> : null}
      onFillMax={state.fillMax}
      maxDisabled={tx.locked}
      range={{
        presets: OPEN_RANGE_UI_PRESETS,
        selected: state.pickerSelected,
        onSelect: state.selectPreset,
        minPrice: "",
        maxPrice: "",
        onMinPrice: () => {},
        onMaxPrice: () => {},
        apr: state.aprState,
        quotedRange: quoted?.range.tickLower !== undefined && quoted.range.tickUpper !== undefined
          ? { tickLower: quoted.range.tickLower, tickUpper: quoted.range.tickUpper }
          : null,
        capitalUsd: null,
        showCustom: false,
        unavailable,
        sameAssetContext,
        sameAssetStrategy: strategy.sameAssetStrategy,
        applyStrategy: strategy.applyStrategy,
        historyWindow: strategy.historyWindow,
        onHistoryWindow: strategy.setHistoryWindow,
        windowReady: strategy.windowReady,
        coverageByWidth: sameAsset.coverageByWidth,
        displayBands,
        strategyRange: sameAsset.headlineRange,
        showBinCap: descriptor.meta.maxRangeUnitsPerPosition === 70
          && (Object.keys(unavailable).length > 0 || Object.values(displayBands ?? {}).some((band) => band.capped)),
        hourlyClosesNote: sameAsset.hourlyClosesNote,
      }}
      parityCenter={sameAssetContext || state.canCenterOnParity ? {
        checked: sameAssetContext ? strategy.centerOnFair : state.centerOnParity,
        onChange: sameAssetContext
          ? (checked) => strategy.applyStrategy(checked ? "fair-centered" : "market-centered")
          : state.setCenterOnParity,
        disabled: tx.locked,
        mintA: pool.mintA,
        mintB: pool.mintB,
      } : undefined}
      rangeHint={!state.rangesError && state.payload && state.presets.length > 0 && !state.presets.some((item) => item.available)
        ? <p role="alert" className="mt-2 text-sm text-cream/80">{copy.modal.noRangeFits}</p>
        : null}
      notes={<RegistryOpenNotes descriptor={descriptor} state={state} />}
      connected={connected}
      onConnect={connect}
      submitLabel={stepText ? `${stepText}…` : copy.modal.create}
      onSubmit={() => { void state.submit(); }}
      submitDisabled={!state.ready}
      submitBusy={tx.locked}
      submitBusyLabel={stepText ? `${stepText}…` : copy.modal.create}
      submitTestId="registry-open-submit"
    />
  </div>;
}
