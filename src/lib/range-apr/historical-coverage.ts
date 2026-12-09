/**
 * Coverage bands for a same-asset "historical average" range. Pure: no venue, no network.
 * The centre is the average of hourly closes. Tight / Standard / Wide are the narrowest
 * multiplicative bands around that centre that contain 50% / 80% / 95% of those closes.
 * Micro is not a coverage band; the venue still uses its tightest step band around the centre.
 */

export type HistoryWindow = "7d" | "30d";

export type SameAssetStrategyName =
  | "market-centered"
  | "fair-centered"
  | "cover-both"
  | "historical-average";

/** Last 7 × 24 and 30 × 24 hourly closes. */
export const WINDOW_HOURS: Record<HistoryWindow, number> = { "7d": 7 * 24, "30d": 30 * 24 };

/** At least three days of hourly closes before historical average can be the default. */
export const MIN_HISTORY_HOURS = 3 * 24;

/** A series whose newest close is older than this, relative to now, is missing data. */
export const STALE_SERIES_SECONDS = 2 * 60 * 60;

const HOUR_SECONDS = 3_600;

export type HourlyClose = { time: number; close: number };

/** Newest usable close time, or 0 when the series has none. */
export function newestCloseTime(candles: readonly HourlyClose[]): number {
  let newest = 0;
  for (const candle of candles) {
    if (Number.isFinite(candle.time) && candle.time > newest && candle.close > 0 && Number.isFinite(candle.close)) newest = candle.time;
  }
  return newest;
}

/**
 * True when the newest close is within `maxLagSeconds` of `nowSeconds`.
 * An older series is missing data: the window is not slid back to that candle.
 */
export function seriesIsFresh(
  candles: readonly HourlyClose[],
  nowSeconds: number,
  maxLagSeconds = STALE_SERIES_SECONDS,
): boolean {
  const newest = newestCloseTime(candles);
  return newest > 0 && nowSeconds >= newest && nowSeconds - newest <= maxLagSeconds;
}

/**
 * Hourly closes in the window ending at `endSeconds` (wall-clock now for a live series).
 * A close exactly one window ago is outside.
 */
export function closesInWindow(
  candles: readonly HourlyClose[],
  window: HistoryWindow,
  endSeconds: number,
): number[] {
  const usable = candles.filter((candle) => Number.isFinite(candle.time) && candle.close > 0 && Number.isFinite(candle.close));
  if (!usable.length || !Number.isFinite(endSeconds)) return [];
  const start = endSeconds - WINDOW_HOURS[window] * HOUR_SECONDS;
  return usable.filter((candle) => candle.time > start && candle.time <= endSeconds).map((candle) => candle.close);
}

export function averageClose(closes: readonly number[]): number | null {
  if (!closes.length) return null;
  let sum = 0;
  for (const close of closes) {
    if (!(close > 0) || !Number.isFinite(close)) return null;
    sum += close;
  }
  const average = sum / closes.length;
  return average > 0 && Number.isFinite(average) ? average : null;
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

/**
 * Smallest band centred on `center` that contains `fraction` of the closes.
 * Distance is multiplicative (`max(close/center, center/close)`), so 0.99 and 1.01 sit equally far from 1.
 * The radius is the k-th closest close, with k = ceil(fraction × n).
 */
export function narrowestCenteredBand(
  closes: readonly number[],
  center: number,
  fraction: number,
): { priceLower: number; priceUpper: number } {
  if (!closes.length || !(center > 0) || !(fraction > 0)) {
    return { priceLower: center, priceUpper: center };
  }
  const ratios = closes.map((close) => Math.max(close / center, center / close)).sort((left, right) => left - right);
  const count = Math.min(closes.length, Math.max(1, Math.ceil(fraction * closes.length)));
  const radius = ratios[count - 1] ?? 1;
  return { priceLower: center / radius, priceUpper: center * radius };
}

/** Share of closes inside [lower, upper], inclusive. 0 when there are no closes. */
export function coverageShare(closes: readonly number[], lower: number, upper: number): number {
  if (!closes.length || !(upper >= lower)) return 0;
  let inside = 0;
  for (const close of closes) {
    if (close >= lower && close <= upper) inside += 1;
  }
  return inside / closes.length;
}

export function hasEnoughHistory(count: number): boolean {
  return count >= MIN_HISTORY_HOURS;
}
