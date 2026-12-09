import { OFF_HOURS_NOTE, STALE_NAV_NOTE, FEE_NOTE } from "./copy";
import {
  averageClose, closesInWindow, coverageShare, narrowestCenteredBand, seriesIsFresh, type HistoryWindow, type HourlyClose,
} from "./historical-coverage";
import { classifyHours } from "./market-hours";
import type { CustomRange, RangeBand, RangeSuggestion } from "./types";

/** US-session closes required before a band is published. A 7-day window keeps about one session per weekday. */
export const MIN_SESSION_CLOSES = 20;

export const COVERAGE_PRESETS = [
  { id: "tight", name: "Tight", fraction: 0.5 },
  { id: "standard", name: "Standard", fraction: 0.8 },
  { id: "wide", name: "Wide", fraction: 0.95 },
] as const;

export function inRangeLabel(share: number, window: HistoryWindow): string {
  const days = window === "7d" ? 7 : 30;
  return `In range ${Math.round(share * 100)}% of the past ${days} days`;
}

export type SuggestInput = {
  candles: readonly HourlyClose[];
  window: HistoryWindow;
  nowSeconds: number;
  priceUnit: string;
  custom?: { priceMin: number; priceMax: number } | null;
};

function latestClose(candles: readonly HourlyClose[]): number | null {
  let best: HourlyClose | null = null;
  for (const candle of candles) {
    if (!(candle.close > 0) || !Number.isFinite(candle.close)) continue;
    if (!best || candle.time > best.time) best = candle;
  }
  return best?.close ?? null;
}

function emptySession(): RangeSuggestion["session"] {
  return {
    hoursInWindow: 0, includedHours: 0, offHours: 0, staleNavHours: 0,
    offHoursNote: OFF_HOURS_NOTE, staleNavNote: STALE_NAV_NOTE,
  };
}

function customBand(closes: readonly number[], custom: { priceMin: number; priceMax: number } | null | undefined, window: HistoryWindow): CustomRange | null {
  if (!custom) return null;
  if (!(custom.priceMin > 0) || !(custom.priceMax > custom.priceMin)) return null;
  const share = coverageShare(closes, custom.priceMin, custom.priceMax);
  return { priceMin: custom.priceMin, priceMax: custom.priceMax, inRangeShare: share, label: inRangeLabel(share, window) };
}

/** Range from hourly closes. Off-hours and stale NAV hours are excluded from the sample and counted in the result. */
export function suggestFromCloses(input: SuggestInput): RangeSuggestion {
  const base = {
    window: input.window,
    note: FEE_NOTE,
    priceUnit: input.priceUnit,
    center: null as number | null,
    currentPrice: latestClose(input.candles),
    presets: [] as RangeBand[],
    custom: null as CustomRange | null,
    session: emptySession(),
  };
  if (!seriesIsFresh(input.candles, input.nowSeconds)) {
    return { ...base, status: "stale-series", reason: "The newest hourly close is more than 2 hours old, so this window is not filled." };
  }
  const inWindow = closesInWindow(input.candles, input.window, input.nowSeconds);
  const classified = classifyHours(inWindow);
  const regular = classified.filter((hour) => hour.flag === "regular").map((hour) => hour.close);
  const session = {
    hoursInWindow: classified.length,
    includedHours: regular.length,
    offHours: classified.filter((hour) => hour.flag === "off-hours").length,
    staleNavHours: classified.filter((hour) => hour.flag === "stale-nav").length,
    offHoursNote: OFF_HOURS_NOTE,
    staleNavNote: STALE_NAV_NOTE,
  };
  const custom = customBand(regular, input.custom, input.window);
  if (regular.length < MIN_SESSION_CLOSES) {
    return {
      ...base, status: "insufficient-history", session, custom,
      reason: `This window has ${regular.length} US-session closes. At least ${MIN_SESSION_CLOSES} are needed.`,
    };
  }
  const center = averageClose(regular);
  if (center === null) {
    return { ...base, status: "insufficient-history", session, custom, reason: "The US-session closes could not be averaged." };
  }
  const presets: RangeBand[] = COVERAGE_PRESETS.map((preset) => {
    const band = narrowestCenteredBand(regular, center, preset.fraction);
    const share = coverageShare(regular, band.priceLower, band.priceUpper);
    return {
      id: preset.id,
      name: preset.name,
      targetCoverage: preset.fraction,
      priceLower: band.priceLower,
      priceUpper: band.priceUpper,
      inRangeShare: share,
      label: inRangeLabel(share, input.window),
    };
  });
  return { status: "ready", reason: null, window: input.window, note: FEE_NOTE, priceUnit: input.priceUnit, center, currentPrice: latestClose(input.candles), presets, custom, session };
}
