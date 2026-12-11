/**
 * Pure same-asset range math of the registry open modal: the venue's band input for a width, the open-request units
 * for the picked preset, the picker's coverage shares and display bands, and the headline tick range. A bin venue
 * snaps each band through its descriptor's priceBandToUnits; a tick venue keeps the strategy's ticks.
 */
import type { DexDescriptor } from "@/lib/dex/client";
import { coverageShare } from "@/lib/range-apr/historical-coverage";
import type { readSameAssetContext } from "@/lib/range-apr/same-asset-detection";
import { openUnitsForStrategy } from "@/lib/range-apr/same-asset-open-units";
import type { useSameAssetStrategy } from "@/lib/range-apr/use-same-asset-strategy";
import type { RangeAprPresetId } from "@/lib/range-apr/types";

type SameAssetStrategyState = ReturnType<typeof useSameAssetStrategy>;
type Meta = DexDescriptor["meta"];
type SameAssetPairContext = NonNullable<ReturnType<typeof readSameAssetContext>>;
type BandWidth = "micro" | "tight" | "standard" | "wide";
type BandInput = Parameters<NonNullable<Meta["priceBandToUnits"]>>[0];
const WIDTHS = ["micro", "tight", "standard", "wide"] as const;

/** The venue's band input for one width: the strategy, prices and decimals, plus the raw historical band when used. */
function bandInputFor(strategy: SameAssetStrategyState, context: SameAssetPairContext | null, width: BandWidth): BandInput {
  const raw = strategy.historicalBands?.[width];
  return {
    strategy: strategy.sameAssetStrategy,
    width,
    marketPrice: context?.marketPriceBPerA ?? 0,
    fairPrice: context?.fairPriceBPerA ?? 0,
    step: context?.tickSpacing ?? 0,
    decimalsA: context?.decimalsA ?? 0,
    decimalsB: context?.decimalsB ?? 0,
    ...(strategy.sameAssetStrategy === "historical-average" && raw
      ? { priceLower: raw.rawLower, priceUpper: raw.rawUpper, centerPrice: raw.center }
      : {}),
  };
}

/** The open-request units of the picked preset under the same-asset strategy, or null without a context or preset. */
export function sameAssetOpenUnits(meta: Meta, strategy: SameAssetStrategyState, context: SameAssetPairContext | null, presetId: RangeAprPresetId | undefined) {
  return context && presetId
    ? openUnitsForStrategy({
      rangeUnit: meta.rangeUnit,
      ticks: strategy.range,
      bins: meta.priceBandToUnits && (presetId === "micro" || presetId === "tight" || presetId === "standard" || presetId === "wide")
        ? meta.priceBandToUnits(bandInputFor(strategy, context, presetId))
        : null,
    })
    : null;
}

/** Coverage share per width: a bin venue's snapped bins under historical average, otherwise the strategy's own shares. */
export function coverageByWidthFor(meta: Meta, strategy: SameAssetStrategyState, context: SameAssetPairContext | null): SameAssetStrategyState["coverageByWidth"] {
  if (!context || strategy.sameAssetStrategy !== "historical-average" || !strategy.historicalBands) return strategy.coverageByWidth;
  const snap = meta.priceBandToUnits;
  if (!snap) return strategy.coverageByWidth;
  return Object.fromEntries(WIDTHS.map((width) => {
    const units = snap(bandInputFor(strategy, context, width));
    const share = units.priceLower !== undefined && units.priceUpper !== undefined
      ? coverageShare(strategy.windowCloses, units.priceLower, units.priceUpper)
      : strategy.historicalBands![width].coverage;
    return [width, share];
  })) as SameAssetStrategyState["coverageByWidth"];
}

/** The picker's bands under historical average (snapped by a bin venue), or null for the other strategies. */
export function displayBandsFor(meta: Meta, strategy: SameAssetStrategyState, context: SameAssetPairContext | null) {
  if (strategy.sameAssetStrategy !== "historical-average" || !strategy.historicalBands || !context) return null;
  const snap = meta.priceBandToUnits;
  return Object.fromEntries(WIDTHS.map((width) => {
    const raw = strategy.historicalBands![width];
    const units = snap?.(bandInputFor(strategy, context, width));
    return [width, {
      priceLower: units?.priceLower ?? raw.priceLower,
      priceUpper: units?.priceUpper ?? raw.priceUpper,
      tickLower: units?.lower ?? raw.tickLower,
      tickUpper: units?.upper ?? raw.tickUpper,
      capped: units?.capped === true,
    }];
  }));
}

/** The strategy range as ticks for the picker headline: bins become tick bounds (upper exclusive). */
export function headlineRangeFor(rangeUnit: Meta["rangeUnit"], units: { lower: number; upper: number } | null, context: SameAssetPairContext | null) {
  return units && context
    ? rangeUnit === "bin"
      ? { tickLower: units.lower * context.tickSpacing, tickUpper: (units.upper + 1) * context.tickSpacing }
      : { tickLower: units.lower, tickUpper: units.upper }
    : null;
}
