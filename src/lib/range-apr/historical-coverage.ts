/**
 * Coverage bands for a same-asset "historical average" range. Pure: no venue, no network.
 * The centre is the average of hourly closes. Tight / Standard / Wide are the narrowest
 * multiplicative bands around that centre that contain 50% / 80% / 95% of those closes.
 * Micro is not a coverage band; the venue still uses its tightest step band around the centre.
 * The band maths is shared with the base-stock range tool in `@/lib/hourly-closes/coverage`.
 */

import { hourlyClosesInWindow, type HistoryWindow, type HourlyClose } from "@/lib/hourly-closes/coverage";

export {
  averageClose,
  coverageShare,
  narrowestCenteredBand,
  seriesIsFresh,
  WINDOW_HOURS,
  type HistoryWindow,
  type HourlyClose,
} from "@/lib/hourly-closes/coverage";

export type SameAssetStrategyName =
  | "market-centered"
  | "fair-centered"
  | "cover-both"
  | "historical-average";

/** At least three days of hourly closes before historical average can be the default. */
export const MIN_HISTORY_HOURS = 3 * 24;

/** Close prices only, in the window ending at `endSeconds` (wall-clock now for a live series). */
export function closesInWindow(
  candles: readonly HourlyClose[],
  window: HistoryWindow,
  endSeconds: number,
): number[] {
  return hourlyClosesInWindow(candles, window, endSeconds).map((candle) => candle.close);
}

/**
 * Median of the closes: the middle one, or the mean of the two middle ones. Unlike the average it does not move
 * for a short spike (a one-hour wick or a thin-book print), so it is the centre for a suggested range.
 * Null when any close is not a positive finite number (the same rule as averageClose) or there are none.
 */
export function medianClose(closes: readonly number[]): number | null {
  if (!closes.length) return null;
  for (const close of closes) {
    if (!(close > 0) || !Number.isFinite(close)) return null;
  }
  const sorted = [...closes].sort((left, right) => left - right);
  const middle = sorted.length >> 1;
  const median = sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
  return median > 0 && Number.isFinite(median) ? median : null;
}

export function hasEnoughHistory(count: number): boolean {
  return count >= MIN_HISTORY_HOURS;
}
