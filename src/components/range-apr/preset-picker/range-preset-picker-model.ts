import "@/lib/engine-host";
import type { OpenRangePreset, OpenRangeUiPreset } from "@sofinance/engine/open-range-presets";
import { MICRO_PRESET_ID, microBandLabel } from "@sofinance/engine/range-apr/micro-range";
import { rangeAprPayload } from "@/lib/range-apr/display-policy";
import { formatEstimate } from "@/lib/range-apr/format";
import type { HistoryWindow, SameAssetStrategyName } from "@/lib/range-apr/historical-coverage";
import type { historicalStrategyCopy } from "@/lib/range-apr/historical-strategy-copy";
import { buildPresetList, type BestButton } from "@/lib/range-apr/preset-list";
import { estimateForSelection, type SelectionEstimate, type TickRange } from "@/lib/range-apr/selection";
import type { PoolRangeAprPayload } from "@/lib/range-apr/types";
import type { OPEN_COPY } from "@/lib/open-copy";
import type { PoolRangeAprState } from "../use-pool-range-apr";

/** Pure view model for the range preset picker: no React, no I/O. */

export type PickerCopy = (typeof OPEN_COPY)[keyof typeof OPEN_COPY]["picker"];
export type HistoryCopy = ReturnType<typeof historicalStrategyCopy>;

export type SameAssetPresetStrategy = SameAssetStrategyName;
export const STRATEGIES = ["market-centered", "fair-centered", "cover-both", "historical-average"] as const;
export const COVERAGE_WIDTHS = ["tight", "standard", "wide", "micro"] as const;
type CoverageWidth = (typeof COVERAGE_WIDTHS)[number];
type PresetId = OpenRangeUiPreset["id"];
type Unavailable = Partial<Record<PresetId, string>>;

export type HistoricalDisplayBand = {
  priceLower: number;
  priceUpper: number;
  tickLower: number;
  tickUpper: number;
  /** The venue cap narrowed this band (Meteora's 70 bins). */
  capped?: boolean;
};

/** Same-asset pair context (market price, fair 1:1, premium) when applicable. */
export type PickerSameAssetContext = { marketPriceBPerA: number; premiumBps: number; tickSpacing: number };

export type RangePresetPickerProps = {
  presets: readonly OpenRangeUiPreset[];
  selected: OpenRangePreset;
  onSelect: (preset: OpenRangePreset) => void;
  minPrice: string;
  maxPrice: string;
  onMinPrice: (value: string) => void;
  onMaxPrice: (value: string) => void;
  apr: PoolRangeAprState;
  /** Aligned ticks of the live quote for the current selection, when one exists. */
  quotedRange: TickRange | null;
  /** USD value of the typed deposit (debounced); missing/invalid uses the common $1,000 preview. */
  capitalUsd?: number | null;
  /** Raydium custom min–max. Meteora has no custom-bin editor yet. */
  showCustom?: boolean;
  /** Venue caps (e.g. Meteora 70 bins) that hide a preset from Best and disable its button. */
  unavailable?: Unavailable;
  /** Same-asset pair context (market price, fair 1:1, premium) when applicable. */
  sameAssetContext?: PickerSameAssetContext | null;
  /** Highlight owned by the parent. When set with `applyStrategy`, the parent applies the band. */
  sameAssetStrategy?: SameAssetPresetStrategy;
  applyStrategy?: (strategy: SameAssetPresetStrategy) => void;
  historyWindow?: HistoryWindow;
  onHistoryWindow?: (window: HistoryWindow) => void;
  windowReady?: { "7d": boolean; "30d": boolean };
  coverageByWidth?: Partial<Record<CoverageWidth, number>> | null;
  /** Snapped historical band per width. Sublabels, the same-band note and the outside warning use these. */
  displayBands?: Partial<Record<CoverageWidth, HistoricalDisplayBand>> | null;
  /** Ticks of the selected strategy, used for the APR headline before a live quote exists. */
  strategyRange?: TickRange | null;
  /** Meteora's 70-bin cap disabled a width or narrowed a historical band. */
  showBinCap?: boolean;
  /** Shown when hourly closes are stale or temporarily unavailable. */
  hourlyClosesNote?: string | null;
};

/** A candidate range the user has not selected, with its estimate (compared inside the APR card). */
export type OtherRange = { id: string; name: string; text: string };

export function formatBandPrice(value: number): string {
  if (!Number.isFinite(value)) return "";
  const digits = Math.abs(value) >= 100 ? 2 : 4;
  return value.toFixed(digits);
}

/** "$1,000" style deposit label; cents only below $10. */
export function formatDepositUsd(value: number): string {
  const amount = Number.isFinite(value) ? value : 1_000;
  return `$${amount.toLocaleString("en-US", { maximumFractionDigits: amount < 10 ? 2 : 0 })}`;
}

/**
 * Re-priced locally for the typed amount (fee share changes with deposit size); ranking is by APR only.
 * Presets behind a venue cap are dropped so they never become Best.
 */
export function pricedPickerPayload(
  served: PoolRangeAprPayload | null, capitalUsd: number | null | undefined, unavailable: Unavailable,
): PoolRangeAprPayload | null {
  if (!served) return null;
  // A payload without the bin model (tests, or a partial snapshot) cannot be re-priced; rank the served estimates as-is.
  const priced = served.model?.bins
    ? rangeAprPayload(served, capitalUsd)
    : served;
  const blocked = (Object.keys(unavailable) as PresetId[]).filter((id) => unavailable[id]);
  return blocked.length ? { ...priced, presets: priced.presets.filter((item) => !unavailable[item.id]) } : priced;
}

type EstimatesInput = {
  data: PoolRangeAprPayload | null;
  presets: readonly OpenRangeUiPreset[];
  selected: OpenRangePreset;
  minPrice: string;
  maxPrice: string;
  capitalUsd?: number | null;
  quotedRange: TickRange | null;
  strategyRange?: TickRange | null;
};

export type PickerEstimates = {
  /** True while the typed deposit is missing/invalid, so the headline says it is the $1,000 preview. */
  preview: boolean;
  selection: SelectionEstimate | null;
  list: ReturnType<typeof buildPresetList>;
  best: BestButton | null;
  bestActive: boolean;
  /** The selected preset is hidden by a venue cap; the picker falls back to Best. */
  hiddenSelection: boolean;
};

/** The selection estimate, the Best button and the preset row for the current payload. */
export function pickerEstimates(input: EstimatesInput): PickerEstimates {
  const { data, presets, selected, minPrice, maxPrice, capitalUsd, quotedRange, strategyRange } = input;
  const preview = !(typeof capitalUsd === "number" && Number.isFinite(capitalUsd) && capitalUsd > 0);
  // A payload without the bin model cannot re-price a strategy band; keep the preset estimate.
  const selectionRange = quotedRange ?? (data?.model?.bins ? strategyRange : null);
  const selection = data ? estimateForSelection(data, { preset: selected, minPrice, maxPrice }, selectionRange) : null;
  // While loading / on error `data` is null, so this is the plain row without "Best" (and no highlight on it).
  const list = buildPresetList(presets, data);
  const best = list.best;
  const bestActive = selected === best?.id;
  // A preset hidden by a venue cap (e.g. Meteora's 70-bin max) falls back to Best.
  const hiddenSelection = !!best && selected !== "custom" && selected !== best.id
    && !list.buttons.some((button) => button.id === selected);
  return { preview, selection, list, best, bestActive, hiddenSelection };
}

type DetailsInput = {
  data: PoolRangeAprPayload | null;
  presets: readonly OpenRangeUiPreset[];
  selected: OpenRangePreset;
  sameAssetStrategy: SameAssetPresetStrategy | undefined;
  sameAssetContext: PickerSameAssetContext | null | undefined;
  displayBands: RangePresetPickerProps["displayBands"];
  unavailable: Unavailable;
  estimates: PickerEstimates;
  copy: PickerCopy;
  historyCopy: HistoryCopy;
};

export type PickerTip = { key: string; label: string; text: string };

export type PickerDetails = {
  /** Short name of a preset, e.g. "Tight". */
  presetLabel: (id: PresetId) => string | undefined;
  /** Sublabel under a range button: the historical band, Micro's percent, or the preset band. */
  band: (id: PresetId) => string | undefined;
  /** Widths that snapped to the same historical band, or null. */
  sameBandNote: string | null;
  /** Market price sits outside the selected historical band. */
  marketOutside: boolean;
  others: OtherRange[];
  tips: PickerTip[];
};

/** Labels, notes and the estimates listed under the APR headline, once the same-asset strategy is known. */
export function pickerDetails(input: DetailsInput): PickerDetails {
  const { data, presets, selected, sameAssetStrategy, sameAssetContext, displayBands, unavailable, estimates, copy, historyCopy } = input;
  const { best, list } = estimates;
  const preset = (id: PresetId) => presets.find((item) => item.id === id);
  // Micro is defined in tick-spacing steps; with the pool known it is shown as a percent like the others.
  const band = (id: PresetId) => {
    const historical = sameAssetStrategy === "historical-average" ? displayBands?.[id] : undefined;
    if (historical) return `${formatBandPrice(historical.priceLower)}–${formatBandPrice(historical.priceUpper)}`;
    if (id === MICRO_PRESET_ID && data) return microBandLabel(data.pool.tickSpacing);
    const text = preset(id)?.band;
    return text === undefined ? text : copy.band(text);
  };
  const sameBandNote = (() => {
    if (sameAssetStrategy !== "historical-average" || !displayBands) return null;
    const groups = new Map<string, string[]>();
    for (const id of COVERAGE_WIDTHS) {
      if (unavailable[id]) continue;
      const shown = displayBands[id];
      if (!shown) continue;
      const key = `${shown.tickLower}:${shown.tickUpper}`;
      groups.set(key, [...(groups.get(key) ?? []), preset(id)?.shortLabel ?? id]);
    }
    const names = [...groups.values()].filter((group) => group.length > 1).map((group) => group.join(", "));
    return names.length ? historyCopy.sameBand(names.join("; ")) : null;
  })();
  const selectedHistorical = (selected === "micro" || selected === "tight" || selected === "standard" || selected === "wide")
    ? displayBands?.[selected]
    : undefined;
  const marketOutside = sameAssetStrategy === "historical-average" && selectedHistorical !== undefined && sameAssetContext !== undefined && sameAssetContext !== null
    && (sameAssetContext.marketPriceBPerA < selectedHistorical.priceLower || sameAssetContext.marketPriceBPerA > selectedHistorical.priceUpper);
  // The estimates live in one place, the APR card: its headline is the selection, and the rest are listed under it.
  const candidates = [
    ...(best ? [{ id: best.id, name: best.resolvedLabel, estimate: best.estimate }] : []),
    ...list.buttons.map((button) => ({ id: button.id, name: preset(button.id)?.shortLabel ?? button.label, estimate: button.estimate })),
  ];
  const others: OtherRange[] = candidates.some((candidate) => candidate.estimate?.status === "ok")
    ? candidates.filter((candidate) => candidate.id !== selected)
      .map((candidate) => ({ id: candidate.id, name: candidate.name, text: formatEstimate(candidate.estimate) }))
    : [];
  const tips: PickerTip[] = [
    ...(best ? [{ key: "best", label: copy.about(copy.best), text: copy.bestHelp }] : []),
    ...presets.filter((item) => item.help).map((item) => ({ key: item.id, label: copy.about(item.shortLabel), text: copy.presetHelp(item.help!) })),
  ];
  return { presetLabel: (id) => preset(id)?.shortLabel, band, sameBandNote, marketOutside, others, tips };
}

type HeadlineView = { value: string; estimated: boolean; detail: string | null };

/** The APR card headline: the selection's estimate, or why there is none. */
export function headlineView(
  apr: PoolRangeAprState, sized: PoolRangeAprPayload | null, preview: boolean, selection: SelectionEstimate | null, copy: PickerCopy,
): HeadlineView {
  let value = "—";
  let estimated = false;
  let detail: string | null = null;
  if (apr.status === "loading") {
    value = copy.estimating;
  } else if (apr.status === "error") {
    detail = copy.estimateError;
  } else if (apr.status === "ready" && selection) {
    if (selection.status === "incomplete") detail = copy.enterMinMax;
    else if (selection.status === "invalid") detail = copy.unavailable("invalid-range");
    else if (selection.estimate.status === "unavailable") detail = copy.unavailable(selection.estimate.reason);
    else {
      value = formatEstimate(selection.estimate);
      estimated = true;
      detail = copy.inRange(selection.estimate.inRangeVolumePct.toFixed(0), preview, formatDepositUsd(sized?.referenceCapitalUsd ?? apr.data.referenceCapitalUsd));
    }
  }
  return { value, estimated, detail };
}
