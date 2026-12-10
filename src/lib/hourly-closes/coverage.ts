/**
 * Hourly-close helpers shared by the same-asset range presets (`range-apr/historical-coverage`) and the base-stock
 * range tool (`base-stock/historical-coverage`). Pure: no venue, no network. Distance from the centre is
 * multiplicative, so a band is the narrowest multiplicative band around the centre that holds a share of the closes.
 */

export type HistoryWindow = "7d" | "30d";

/** Last 7 × 24 and 30 × 24 hourly closes. */
export const WINDOW_HOURS: Record<HistoryWindow, number> = { "7d": 7 * 24, "30d": 30 * 24 };

/** A series whose newest close is older than this, relative to now, is missing data. */
const STALE_SERIES_SECONDS = 2 * 60 * 60;

const HOUR_SECONDS = 3_600;

export type HourlyClose = { time: number; close: number };

/** Newest usable close time, or 0 when the series has none. */
function newestCloseTime(candles: readonly HourlyClose[]): number {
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
 * Usable hourly candles in the window ending at `endSeconds` (wall-clock now for a live series).
 * A close exactly one window ago is outside.
 */
export function hourlyClosesInWindow(
  candles: readonly HourlyClose[],
  window: HistoryWindow,
  endSeconds: number,
): HourlyClose[] {
  const usable = candles.filter((candle) => Number.isFinite(candle.time) && candle.close > 0 && Number.isFinite(candle.close));
  if (!usable.length || !Number.isFinite(endSeconds)) return [];
  const start = endSeconds - WINDOW_HOURS[window] * HOUR_SECONDS;
  return usable.filter((candle) => candle.time > start && candle.time <= endSeconds);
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
