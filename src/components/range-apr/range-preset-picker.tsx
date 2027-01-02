"use client";
import "@/lib/engine-host";

import { InfoTip } from "../info-tip";
import { CustomRangeInputs } from "./preset-picker/custom-range-inputs";
import { BestPresetRow, PresetButtonRow } from "./preset-picker/preset-buttons";
import { PresetPickerNotes } from "./preset-picker/preset-picker-notes";
import { RangeAprHeadline } from "./preset-picker/range-apr-headline";
import type { RangePresetPickerProps } from "./preset-picker/range-preset-picker-model";
import { SameAssetStrategyControls } from "./preset-picker/same-asset-strategy-controls";
import { useRangePresetPicker } from "./preset-picker/use-range-preset-picker";

export type { HistoricalDisplayBand } from "./preset-picker/range-preset-picker-model";

/**
 * Range picker shared by the Raydium Create-position modal and the pool page plan: the Best row, the preset
 * buttons (+ Custom), same-asset strategies, and the APR card. State lives in `useRangePresetPicker`.
 */
export function RangePresetPicker(props: RangePresetPickerProps) {
  const {
    presets, selected, onSelect, minPrice, maxPrice, onMinPrice, onMaxPrice, apr,
    showCustom = true, sameAssetContext, historyWindow, onHistoryWindow, windowReady, coverageByWidth, showBinCap = false,
    hourlyClosesNote,
  } = props;
  const view = useRangePresetPicker(props);
  const { locale, copy, historyCopy, best, bestActive, band, presetLabel } = view;

  return (
    <>
      <div className="mt-4 flex items-center gap-1.5 text-xs text-smoke">
        <span>{copy.priceRange}</span>
        {view.tips.map((tip) => <InfoTip key={tip.key} label={tip.label}>{tip.text}</InfoTip>)}
      </div>
      {hourlyClosesNote ? (
        <p className="mt-1.5 text-[11px] leading-5 text-cream/70" role="status" data-testid="hourly-closes-status">{hourlyClosesNote}</p>
      ) : null}
      {sameAssetContext && sameAssetContext.marketPriceBPerA && sameAssetContext.premiumBps !== undefined && (
        <SameAssetStrategyControls
          context={sameAssetContext}
          selected={selected}
          sameAssetStrategy={view.sameAssetStrategy}
          onStrategy={view.handleStrategyChange}
          historyWindow={historyWindow}
          onHistoryWindow={onHistoryWindow}
          windowReady={windowReady}
          copy={copy}
          historyCopy={historyCopy}
        />
      )}
      <div className="mt-2 space-y-2" role="group" aria-label={copy.presetsAria}>
        <BestPresetRow best={best} active={bestActive} loading={apr.status === "loading"} band={band} onSelect={onSelect} copy={copy} />
        <PresetButtonRow
          buttons={view.list.buttons}
          selected={selected}
          unavailable={view.unavailable}
          showCustom={showCustom}
          presetLabel={presetLabel}
          band={band}
          onSelect={onSelect}
          copy={copy}
          locale={locale}
        />
        <PresetPickerNotes
          presets={presets}
          sameAssetStrategy={view.sameAssetStrategy}
          coverageByWidth={coverageByWidth}
          historyWindow={historyWindow}
          unavailable={view.unavailable}
          presetLabel={presetLabel}
          sameBandNote={view.sameBandNote}
          marketOutside={view.marketOutside}
          showBinCap={showBinCap}
          historyCopy={historyCopy}
          locale={locale}
        />
      </div>
      {showCustom && selected === "custom" && (
        <CustomRangeInputs minPrice={minPrice} maxPrice={maxPrice} onMinPrice={onMinPrice} onMaxPrice={onMaxPrice} copy={copy} />
      )}
      <RangeAprHeadline apr={apr} sized={view.sized} preview={view.preview} selection={view.selection} best={bestActive ? best : null} others={view.others} />
    </>
  );
}
