import { describe, it, expect } from "vitest";
import {
  computeFairPriceBPerA,
  computePremiumBps,
  buildSameAssetContext,
  computeCenteredRange,
  computeCoverBothRange,
  defaultSameAssetStrategy,
  formatPremiumBps,
  sameAssetRangeFor,
  strategyExplanation,
  type SameAssetPairContext,
} from "./same-asset-presets";

describe("computeFairPriceBPerA", () => {
  it("returns 1 for stock pairs with multiplier 1", () => {
    expect(computeFairPriceBPerA({ multiplierA: 1, multiplierB: 1, wrappedSide: "A" })).toBe(1);
  });

  it("returns multiplierA / multiplierB", () => {
    expect(computeFairPriceBPerA({ multiplierA: 1, multiplierB: 1.05, wrappedSide: "B" })).toBeCloseTo(1 / 1.05);
  });

  it("throws when multipliers are invalid", () => {
    expect(() => computeFairPriceBPerA({ multiplierA: 0, multiplierB: 1, wrappedSide: "A" })).toThrow();
    expect(() => computeFairPriceBPerA({ multiplierA: 1, multiplierB: -1, wrappedSide: "A" })).toThrow();
  });
});

describe("computePremiumBps", () => {
  it("returns 0 when market equals fair", () => {
    expect(computePremiumBps(1, 1)).toBe(0);
  });

  it("returns positive bps when market is above fair", () => {
    const premium = computePremiumBps(1.00054, 1);
    expect(premium).toBeCloseTo(5.4, 1);
  });

  it("returns negative bps when market is below fair", () => {
    const discount = computePremiumBps(0.9995, 1);
    expect(discount).toBeCloseTo(-5, 1);
  });

  it("returns 0 for invalid prices (graceful degradation)", () => {
    expect(computePremiumBps(0, 1)).toBe(0);
    expect(computePremiumBps(1, NaN)).toBe(0);
    expect(computePremiumBps(NaN, 1)).toBe(0);
    expect(computePremiumBps(-1, 1)).toBe(0);
  });
});

describe("buildSameAssetContext", () => {
  const SPCX_POOL = {
    tickCurrent: 54,
    sqrtPriceX64: "18446744073710000000", // ~1.00054
    decimalsA: 6,
    decimalsB: 6,
    tickSpacing: 1,
    multiplierA: 1,
    multiplierB: 1,
    wrappedSide: "B" as const,
    plainSymbol: "SPCX",
    wrappedSymbol: "SPCXx",
  };

  it("computes market price from sqrtPriceX64", () => {
    const context = buildSameAssetContext(SPCX_POOL);
    expect(context).not.toBeNull();
    expect(context!.marketPriceBPerA).toBeGreaterThan(0);
  });

  it("sets fair price to 1 for stock pairs", () => {
    const context = buildSameAssetContext(SPCX_POOL);
    expect(context).not.toBeNull();
    expect(context!.fairPriceBPerA).toBe(1);
  });

  it("computes premium correctly", () => {
    const context = buildSameAssetContext(SPCX_POOL);
    expect(context).not.toBeNull();
    // Market is slightly above 1, so premium should be positive and small
    expect(context!.premiumBps).toBeGreaterThan(0);
    expect(context!.premiumBps).toBeLessThan(10);
  });

  it("includes all metadata", () => {
    const context = buildSameAssetContext(SPCX_POOL);
    expect(context).not.toBeNull();
    expect(context!.wrappedSide).toBe("B");
    expect(context!.plainSymbol).toBe("SPCX");
    expect(context!.wrappedSymbol).toBe("SPCXx");
    expect(context!.tickSpacing).toBe(1);
  });
});

describe("computeCenteredRange", () => {
  it("returns a range centered on the given price", () => {
    const range = computeCenteredRange(1, 5, 6, 6, 1);
    expect(range.tickLower).toBeLessThan(0);
    expect(range.tickUpper).toBeGreaterThan(0);
    expect(range.priceLower).toBeCloseTo(0.9995, 4);
    expect(range.priceUpper).toBeCloseTo(1.0005, 4);
  });

  it("aligns ticks to tickSpacing", () => {
    const range = computeCenteredRange(1, 30, 6, 6, 10);
    expect(Math.abs(range.tickLower % 10)).toBe(0);
    expect(Math.abs(range.tickUpper % 10)).toBe(0);
  });

  it("ensures tickUpper > tickLower", () => {
    const range = computeCenteredRange(1, 1, 6, 6, 100);
    expect(range.tickUpper).toBeGreaterThan(range.tickLower);
  });
});

describe("computeCoverBothRange", () => {
  it("spans fair and market price", () => {
    const context: SameAssetPairContext = {
      marketPriceBPerA: 1.0005,
      fairPriceBPerA: 1,
      premiumBps: 5,
      tickSpacing: 1,
      decimalsA: 6,
      decimalsB: 6,
      tickCurrent: 50,
      sqrtPriceX64: "18446744073709551616",
      wrappedSide: "B",
      plainSymbol: "SPCX",
      wrappedSymbol: "SPCXx",
    };
    const range = computeCoverBothRange(context, 5);
    expect(range.priceLower).toBeLessThan(1);
    expect(range.priceUpper).toBeGreaterThan(1.0005);
  });

  it("includes buffer on both sides", () => {
    const context: SameAssetPairContext = {
      marketPriceBPerA: 1.001,
      fairPriceBPerA: 1,
      premiumBps: 10,
      tickSpacing: 1,
      decimalsA: 6,
      decimalsB: 6,
      tickCurrent: 100,
      sqrtPriceX64: "18446744073709551616",
      wrappedSide: "B",
      plainSymbol: "SPCX",
      wrappedSymbol: "SPCXx",
    };
    const range = computeCoverBothRange(context, 10);
    // Lower should be fair * (1 - 0.001) = 0.999
    expect(range.priceLower).toBeLessThan(1);
    // Upper should be market * (1 + 0.001) = 1.002001
    expect(range.priceUpper).toBeGreaterThan(1.001);
  });
});

describe("defaultSameAssetStrategy", () => {
  it("returns market-centered for small premium", () => {
    expect(defaultSameAssetStrategy(3)).toBe("market-centered");
    expect(defaultSameAssetStrategy(-2)).toBe("market-centered");
  });

  it("returns cover-both for moderate premium", () => {
    expect(defaultSameAssetStrategy(10)).toBe("cover-both");
    expect(defaultSameAssetStrategy(-30)).toBe("cover-both");
    expect(defaultSameAssetStrategy(50)).toBe("cover-both");
  });

  it("returns market-centered for large premium", () => {
    expect(defaultSameAssetStrategy(100)).toBe("market-centered");
    expect(defaultSameAssetStrategy(-75)).toBe("market-centered");
  });

  it("uses historical average once three days of hourly closes exist", () => {
    expect(defaultSameAssetStrategy(3, 72)).toBe("historical-average");
    expect(defaultSameAssetStrategy(10, 200)).toBe("historical-average");
    expect(defaultSameAssetStrategy(10, 71)).toBe("cover-both");
  });
});

describe("formatPremiumBps", () => {
  it("formats positive premium", () => {
    expect(formatPremiumBps(5.4)).toBe("+5.4 bps");
    expect(formatPremiumBps(12.34)).toBe("+12.3 bps");
  });

  it("formats negative discount", () => {
    expect(formatPremiumBps(-3.2)).toBe("−3.2 bps");
  });

  it("formats zero", () => {
    expect(formatPremiumBps(0)).toBe("+0.0 bps");
  });
});

describe("sameAssetRangeFor", () => {
  const context: SameAssetPairContext = {
    marketPriceBPerA: 1.00054,
    fairPriceBPerA: 1,
    premiumBps: 5.4,
    tickSpacing: 1,
    decimalsA: 6,
    decimalsB: 6,
    tickCurrent: 54,
    sqrtPriceX64: "18446744073710000000",
    wrappedSide: "B",
    plainSymbol: "SPCX",
    wrappedSymbol: "SPCXx",
  };

  it("includes micro, so a Best = Micro click has a band", () => {
    const market = sameAssetRangeFor(context, "market-centered", "micro");
    const cover = sameAssetRangeFor(context, "cover-both", "micro");
    expect(market).not.toBeNull();
    expect(market!.tickUpper - market!.tickLower).toBe(4);
    expect(cover!.tickUpper).toBeGreaterThan(cover!.tickLower);
    expect(cover!.priceLower).toBeLessThan(1);
    expect(cover!.priceUpper).toBeGreaterThan(1.00054);
    expect(sameAssetRangeFor(context, "market-centered", "custom")).toBeNull();
  });
});

describe("strategyExplanation", () => {
  it("returns explanation for each strategy", () => {
    expect(strategyExplanation("market-centered")).toContain("market price");
    expect(strategyExplanation("fair-centered")).toContain("1:1");
    expect(strategyExplanation("cover-both")).toContain("both");
    expect(strategyExplanation("historical-average")).toContain("average hourly close");
    expect(strategyExplanation("historical-average")).not.toMatch(/\b(backtest|earn|yield|APY|guaranteed)\b/i);
  });
});
