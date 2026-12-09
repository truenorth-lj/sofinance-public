import { describe, expect, it } from "vitest";
import {
  averageClose, closesInWindow, coverageShare, hasEnoughHistory, medianClose, MIN_HISTORY_HOURS, narrowestCenteredBand, seriesIsFresh,
} from "./historical-coverage";

const HOUR = 3_600;
const END = 1_700_000_000;

function series(count: number, closeAt: (hourAgo: number) => number) {
  return Array.from({ length: count }, (_, index) => {
    const hourAgo = index + 1;
    return { time: END - hourAgo * HOUR, close: closeAt(hourAgo) };
  });
}

describe("medianClose", () => {
  it("is the middle close, or the mean of the two middle ones", () => {
    expect(medianClose([3, 1, 2])).toBe(2);
    expect(medianClose([4, 1, 2, 3])).toBe(2.5);
    expect(medianClose([1.5])).toBe(1.5);
  });

  it("does not move for a spike that moves the average", () => {
    const closes = [...Array.from({ length: 99 }, () => 1), 50];
    expect(averageClose(closes)).toBeCloseTo(1.49, 10);
    expect(medianClose(closes)).toBe(1);
  });

  it("is null for no closes or a close that is not a positive finite number", () => {
    expect(medianClose([])).toBeNull();
    expect(medianClose([1, 0, 1])).toBeNull();
    expect(medianClose([1, Number.NaN])).toBeNull();
    expect(medianClose([1, -2, 3])).toBeNull();
  });
});

describe("historical coverage", () => {
  it("averages the closes inside a window that ends at a given time", () => {
    const candles = series(800, (hourAgo) => (hourAgo <= 168 ? 1 : 1.02));
    const newest = END - HOUR;
    const week = closesInWindow(candles, "7d", newest);
    const month = closesInWindow(candles, "30d", newest);
    expect(week).toHaveLength(168);
    expect(month).toHaveLength(720);
    expect(averageClose(week)).toBe(1);
    expect(averageClose(month)).toBeCloseTo((168 + 552 * 1.02) / 720, 10);
    expect(hasEnoughHistory(week.length)).toBe(true);
    expect(hasEnoughHistory(MIN_HISTORY_HOURS - 1)).toBe(false);
  });

  it("uses the narrowest multiplicative band around the centre for 50%, 80% and 95%", () => {
    // 152 closes at 1, 8 at 1.01, 8 at 0.99. Centre is 1.
    const closes = series(168, (hourAgo) => (hourAgo % 20 === 0 ? 1.01 : hourAgo % 20 === 10 ? 0.99 : 1)).map((candle) => candle.close);
    expect(averageClose(closes)).toBeCloseTo(1, 10);
    const tight = narrowestCenteredBand(closes, 1, 0.5);
    const standard = narrowestCenteredBand(closes, 1, 0.8);
    const wide = narrowestCenteredBand(closes, 1, 0.95);
    // 50% and 80% are both inside the 152 closes that sit on the centre.
    expect(tight).toEqual({ priceLower: 1, priceUpper: 1 });
    expect(standard).toEqual({ priceLower: 1, priceUpper: 1 });
    // 95% needs 160 closes. 1.01 is closer to the centre than 0.99, so the radius is 1.01
    // and the eight 0.99 closes sit just outside the symmetric band: 160 of 168 are inside.
    expect(wide.priceLower).toBeCloseTo(1 / 1.01, 10);
    expect(wide.priceUpper).toBeCloseTo(1.01, 10);
    expect(coverageShare(closes, wide.priceLower, wide.priceUpper)).toBeCloseTo(160 / 168, 10);
    expect(coverageShare(closes, 1, 1)).toBeCloseTo(152 / 168, 10);
  });

  it("anchors a live window at now and treats a stale series as no closes", () => {
    const candles = series(200, () => 1);
    const now = END + 10 * 24 * HOUR;
    expect(seriesIsFresh(candles, now)).toBe(false);
    expect(closesInWindow(candles, "7d", now)).toEqual([]);
    const freshNow = END;
    expect(seriesIsFresh(candles, freshNow)).toBe(true);
    expect(closesInWindow(candles, "7d", freshNow)).toHaveLength(167);
  });
});
