import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { OpenRangePreset } from "@sofinance/engine/open-range-presets";
import {
  closesInWindow, hasEnoughHistory, type HistoryWindow, type HourlyClose,
} from "./historical-coverage";
import {
  defaultSameAssetStrategy, historicalPresetBands, sameAssetRangeFor,
  type HistoricalBand, type SameAssetBand, type SameAssetPairContext, type SameAssetPresetStrategy, type SameAssetWidth,
} from "./same-asset-presets";

const WIDTHS: readonly SameAssetWidth[] = ["micro", "tight", "standard", "wide"];
const NO_CLOSES: readonly HourlyClose[] = [];

function isWidth(value: string): value is SameAssetWidth {
  return value === "micro" || value === "tight" || value === "standard" || value === "wide";
}

/**
 * Owns the same-asset strategy for an open form.
 * The highlight is the user's pick, or the default until they pick. The default is historical
 * average (7d) once three days of hourly closes are in hand, otherwise the premium rule.
 * A premium or a candle payload that arrives after the first render updates that default.
 * The matching band is pushed to the price fields, and the fair-price checkbox is on only for 1:1-centred.
 */
export function useSameAssetStrategy(
  sameAssetContext: SameAssetPairContext | null | undefined,
  selected: OpenRangePreset | string,
  onMinPrice: (value: string) => void,
  onMaxPrice: (value: string) => void,
  onCenterOnFair?: (checked: boolean) => void,
  hourlyCloses?: readonly HourlyClose[] | null,
) {
  const [chosen, setChosen] = useState<SameAssetPresetStrategy | null>(null);
  const [historyWindow, setWindow] = useState<HistoryWindow>("7d");
  const candles = hourlyCloses ?? NO_CLOSES;
  const endSeconds = candles.reduce((max, candle) => Math.max(max, candle.time), 0);
  const windowCloses = useMemo(
    () => (endSeconds > 0 ? closesInWindow(candles, historyWindow, endSeconds) : []),
    [candles, historyWindow, endSeconds],
  );
  const weekCount = endSeconds > 0 ? closesInWindow(candles, "7d", endSeconds).length : 0;
  const monthCount = endSeconds > 0 ? closesInWindow(candles, "30d", endSeconds).length : 0;
  const strategy: SameAssetPresetStrategy = chosen
    ?? (sameAssetContext ? defaultSameAssetStrategy(sameAssetContext.premiumBps, weekCount) : "cover-both");
  const historical = useMemo(
    () => (sameAssetContext && strategy === "historical-average" ? historicalPresetBands(sameAssetContext, windowCloses) : null),
    [sameAssetContext, strategy, windowCloses],
  );
  const range = useMemo((): (SameAssetBand & { coverage?: number }) | null => {
    if (!sameAssetContext || selected === "custom") return null;
    if (strategy === "historical-average") return isWidth(selected) ? historical?.[selected] ?? null : null;
    return sameAssetRangeFor(sameAssetContext, strategy, selected);
  }, [sameAssetContext, strategy, selected, historical]);

  const applyStrategy = useCallback((next: SameAssetPresetStrategy) => {
    setChosen(next);
  }, []);
  const setHistoryWindow = useCallback((next: HistoryWindow) => {
    const ready = next === "30d" ? monthCount : weekCount;
    if (!hasEnoughHistory(ready)) return;
    setWindow(next);
    setChosen("historical-average");
  }, [monthCount, weekCount]);

  const applied = useRef("");
  useEffect(() => {
    if (!range) return;
    const key = `${strategy}|${historyWindow}|${selected}|${range.tickLower}|${range.tickUpper}|${range.priceLower}|${range.priceUpper}`;
    if (applied.current === key) return;
    applied.current = key;
    onMinPrice(range.priceLower.toString());
    onMaxPrice(range.priceUpper.toString());
    onCenterOnFair?.(strategy === "fair-centered");
  }, [range, strategy, historyWindow, selected, onMinPrice, onMaxPrice, onCenterOnFair]);

  const coverageByWidth = historical
    ? Object.fromEntries(WIDTHS.map((width) => [width, historical[width].coverage])) as Record<SameAssetWidth, number>
    : null;
  const rawBand: Pick<HistoricalBand, "rawLower" | "rawUpper" | "center"> | null = historical && isWidth(selected)
    ? historical[selected]
    : null;

  return {
    sameAssetStrategy: strategy,
    applyStrategy,
    range,
    centerOnFair: strategy === "fair-centered",
    historyWindow,
    setHistoryWindow,
    windowReady: { "7d": hasEnoughHistory(weekCount), "30d": hasEnoughHistory(monthCount) },
    coverageByWidth,
    /** Pre-snap prices for the selected width, so a bin venue snaps the coverage band itself. */
    rawBand,
    /** Every width, so a bin venue can report the share its snapped bins actually contain. */
    historicalBands: historical,
    windowCloses,
  };
}
