import type { OpenRangeUiPreset } from "@sofinance/engine/open-range-presets";
import type { Locale } from "@/i18n/config";
import { OPEN_COPY } from "@/lib/open-copy";
import type { HistoryWindow } from "@/lib/range-apr/historical-coverage";
import {
  COVERAGE_WIDTHS, type HistoryCopy, type RangePresetPickerProps, type SameAssetPresetStrategy,
} from "./range-preset-picker-model";

type PresetId = OpenRangeUiPreset["id"];

/** Notes under the range buttons: historical in-range shares, venue-cap reasons and the Meteora bin-cap note. */
export function PresetPickerNotes({
  presets, sameAssetStrategy, coverageByWidth, historyWindow, unavailable, presetLabel, sameBandNote, marketOutside,
  showBinCap, historyCopy, locale,
}: {
  presets: readonly OpenRangeUiPreset[];
  sameAssetStrategy: SameAssetPresetStrategy | undefined;
  coverageByWidth: RangePresetPickerProps["coverageByWidth"];
  historyWindow?: HistoryWindow;
  unavailable: Partial<Record<PresetId, string>>;
  presetLabel: (id: PresetId) => string | undefined;
  sameBandNote: string | null;
  marketOutside: boolean;
  showBinCap: boolean;
  historyCopy: HistoryCopy;
  locale: Locale;
}) {
  return (
    <>
      {sameAssetStrategy === "historical-average" && coverageByWidth ? (
        <div className="space-y-0.5" data-testid="historical-coverage">
          {COVERAGE_WIDTHS.map((id) => {
            if (unavailable[id]) return null;
            const share = coverageByWidth[id];
            if (share === undefined) return null;
            const days = (historyWindow ?? "7d") === "30d" ? "30" : "7";
            return (
              <p key={id} className="text-[11px] leading-4 text-cream/80" data-testid={`historical-coverage-${id}`}>
                {presetLabel(id) ?? id}: {historyCopy.inRangeShare(String(Math.round(share * 100)), days)}
              </p>
            );
          })}
          {sameBandNote ? <p className="text-[11px] leading-4 text-cream/80" data-testid="historical-same-band">{sameBandNote}</p> : null}
          {marketOutside ? <p className="text-[11px] leading-4 text-cream/80" data-testid="historical-outside">{historyCopy.outsideBand}</p> : null}
        </div>
      ) : null}
      {Object.entries(unavailable).map(([id, reason]) => reason
        ? <p key={id} className="mt-2 text-xs leading-5 text-cream/80">{presets.find((item) => item.id === id)?.shortLabel ?? id}: {OPEN_COPY[locale].reason(reason)}</p> : null)}
      {showBinCap ? <p className="mt-2 text-xs leading-5 text-cream/80" data-testid="bin-cap-note">{historyCopy.binCap}</p> : null}
    </>
  );
}
