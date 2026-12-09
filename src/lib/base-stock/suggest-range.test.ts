import { describe, expect, it } from "vitest";
import { MIN_SESSION_CLOSES, inRangeLabel, suggestFromCloses } from "./suggest-range";

const HOUR = 3_600;

function sessionCandles(count: number, end: number, closeAt: (index: number) => number) {
  const candles = [];
  for (let index = 0; index < count; index += 1) {
    const time = end - (count - index) * HOUR;
    const date = new Date(time * 1000);
    const weekday = date.getUTCDay();
    const hour = date.getUTCHours();
    // 15:00 America/New_York in December is 20:00 UTC, a Wednesday in this fixture's end.
    void weekday;
    void hour;
    candles.push({ time, close: closeAt(index) });
  }
  return candles;
}

describe("suggestFromCloses", () => {
  const end = Date.UTC(2026, 11, 9, 21, 0, 0) / 1000;

  it("builds Tight / Standard / Wide from US-session closes and labels the share", () => {
    const candles = [];
    for (let hour = 0; hour < 24 * 10; hour += 1) {
      const time = end - (24 * 10 - hour) * HOUR;
      candles.push({ time, close: 100 + (hour % 5) });
    }
    const result = suggestFromCloses({ candles, window: "7d", nowSeconds: end, priceUnit: "USDC per 1 NVDAc" });
    expect(result.status).toBe("ready");
    expect(result.session.includedHours).toBeGreaterThanOrEqual(MIN_SESSION_CLOSES);
    expect(result.session.offHours).toBeGreaterThan(0);
    expect(result.currentPrice).toBe(candles.at(-1)?.close);
    expect(result.center).toBeTypeOf("number");
    expect(result.presets.map((preset) => preset.name)).toEqual(["Tight", "Standard", "Wide"]);
    expect(result.presets.map((preset) => preset.targetCoverage)).toEqual([0.5, 0.8, 0.95]);
    for (const preset of result.presets) {
      expect(preset.label).toMatch(/^In range \d+% of the past 7 days$/);
      expect(preset.inRangeShare).toBeGreaterThanOrEqual(preset.targetCoverage - 1e-9);
      expect(preset.priceLower).toBeLessThanOrEqual(preset.priceUpper);
    }
    expect(result.note).toBe("Fees not guaranteed");
    expect(result.session.staleNavNote).toMatch(/Chainlink NAV/);
  });

  it("reports custom coverage over the same US-session closes", () => {
    const candles = sessionCandles(24 * 12, end, (index) => 100 + (index % 7));
    const result = suggestFromCloses({
      candles, window: "30d", nowSeconds: end, priceUnit: "USDC per 1 NVDAc",
      custom: { priceMin: 90, priceMax: 120 },
    });
    expect(result.status).toBe("ready");
    expect(result.custom?.label).toMatch(/^In range \d+% of the past 30 days$/);
    expect(result.custom?.inRangeShare).toBeGreaterThan(0.9);
  });

  it("does not publish a band when the series is old or the session sample is short", () => {
    const candles = sessionCandles(30, end - 10 * 24 * HOUR, () => 100);
    expect(suggestFromCloses({ candles, window: "7d", nowSeconds: end, priceUnit: "quote per 1 base" }).status).toBe("stale-series");
    const fresh = [{ time: end - HOUR, close: 100 }];
    const short = suggestFromCloses({ candles: fresh, window: "7d", nowSeconds: end, priceUnit: "quote per 1 base" });
    expect(short.status).toBe("insufficient-history");
    expect(short.presets).toEqual([]);
  });

  it("rounds the published share to a whole percent", () => {
    expect(inRangeLabel(0.804, "7d")).toBe("In range 80% of the past 7 days");
    expect(inRangeLabel(0.5, "30d")).toBe("In range 50% of the past 30 days");
  });
});
