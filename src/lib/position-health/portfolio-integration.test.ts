import { describe, expect, it } from "vitest";
import type { RwaPairRow } from "@/lib/rwa-pairs";
import type { UnifiedPosition } from "@/lib/unified-positions/model";
import { assessPositionWithCache, buildPoolMetricsCache, lookupPoolMetrics } from "./portfolio-integration";
import { suggestionDataFixture } from "./suggestion.fixture";

function pair(over: Partial<RwaPairRow> & Pick<RwaPairRow, "poolAddress" | "symbolA" | "symbolB">): RwaPairRow {
  return over as RwaPairRow;
}

describe("buildPoolMetricsCache", () => {
  it("keys a pair by pool address when protocol is missing", () => {
    const cache = buildPoolMetricsCache([
      pair({ poolAddress: "PoolA", symbolA: "SPCX", symbolB: "SPCXx", tvlUsd: 100, fees24hUsd: 2, feeTierBps: 1 }),
    ]);

    expect(lookupPoolMetrics(cache, "PoolA")).toMatchObject({
      symbolA: "SPCX",
      symbolB: "SPCXx",
      tvlUsd: 100,
    });
    expect(cache.has("undefined:PoolA")).toBe(false);
  });

  it("skips rows that have no pool address", () => {
    const cache = buildPoolMetricsCache([
      pair({ poolAddress: "", symbolA: "SPCX", symbolB: "SPCXx" }),
      { symbolA: "SPCX", symbolB: "SPCXx" } as RwaPairRow,
    ]);
    expect(cache.size).toBe(0);
  });
});

describe("lookupPoolMetrics", () => {
  const cache = buildPoolMetricsCache([
    pair({
      poolAddress: "PoolA",
      protocol: "raydium-clmm",
      symbolA: "SPCX",
      symbolB: "SPCXx",
      tvlUsd: 10,
      fees24hUsd: 1,
      feeTierBps: 1,
    }),
  ]);

  it("finds a pool by address", () => {
    expect(lookupPoolMetrics(cache, "PoolA")?.tvlUsd).toBe(10);
  });

  it("falls back from a protocol-prefixed id to the pool address", () => {
    expect(lookupPoolMetrics(cache, "raydium-clmm:PoolA")?.symbolA).toBe("SPCX");
  });

  it("returns undefined for an unknown pool", () => {
    expect(lookupPoolMetrics(cache, "missing")).toBeUndefined();
    expect(lookupPoolMetrics(cache, "")).toBeUndefined();
  });
});

describe("assessPositionWithCache", () => {
  it("reports an out-of-range tick position once the ticks are prices", () => {
    const cache = buildPoolMetricsCache([
      pair({ poolAddress: "PoolA", symbolA: "SPCX", symbolB: "SPCXx", tvlUsd: 100_000, fees24hUsd: 50, feeTierBps: 1 }),
    ]);
    const position = {
      key: "raydium-clmm:mint",
      source: "raydium-clmm",
      chain: "solana",
      nativeId: "mint",
      poolId: "raydium-clmm:PoolA",
      tokenA: { id: "a", symbol: "SPCX", decimals: 6 },
      tokenB: { id: "b", symbol: "SPCXx", decimals: 8 },
      range: { mode: "tick", tickLower: -10, tickUpper: 10, currentTick: 100 },
      rangeStatus: "above",
      liquidity: "1000",
      valueUsd: 10,
      native: {},
    } as UnifiedPosition;

    const findings = assessPositionWithCache(position, cache);
    expect(findings[0]).toMatchObject({ type: "out-of-range-above", severity: "critical" });
  });

  it("copies the listed price and a Meteora bin step onto the cache", () => {
    const cache = buildPoolMetricsCache([
      pair({ poolAddress: "PoolM", symbolA: "SPCX", symbolB: "SPCXx", priceBPerA: 1.08, binStep: 1 }),
    ]);
    expect(lookupPoolMetrics(cache, "PoolM")).toMatchObject({ priceBPerA: 1.08, tickSpacing: 1 });
  });

  it("still reports out of range when the pool is not in the pair list", () => {
    const position = venuePosition("raydium-clmm", {
      range: { mode: "price", lower: 0.98, upper: 1.02, current: 1.08 },
      native: { tickCurrent: 800, tickSpacing: 1 },
    });
    const findings = assessPositionWithCache(position, null);
    expect(findings[0]).toMatchObject({ type: "out-of-range-above", severity: "critical" });
    expect(findings.some((finding) => finding.type === "dead-pool" || finding.type === "better-pool")).toBe(false);
  });

  it.each([
    ["Raydium", "raydium-clmm", { mode: "tick", tickLower: -100, tickUpper: 100, currentTick: 500 }, { tickSpacing: 1, tickCurrent: 500 }],
    ["Orca", "orca-whirlpool", { mode: "price", lower: 0.98, upper: 1.02, current: 1.08 }, { tickCurrent: 800, tickSpacing: 1 }],
    ["Byreal", "byreal-clmm", { mode: "price", lower: 0.98, upper: 1.02, current: 1.08 }, { tickCurrent: 800, tickSpacing: 1 }],
    ["Meteora", "meteora-dlmm", { mode: "price", lower: 0.98, upper: 1.02, current: 1.08 }, { activeBinId: 80, binStep: 1 }],
  ] as const)("suggests a range for %s on the portfolio path", (_name, source, range, native) => {
    const findings = assessPositionWithCache(venuePosition(source, { range, native }), new Map());
    const finding = findings.find((item) => item.type === "out-of-range-above");
    expect(finding?.suggestedRange).toEqual(expect.objectContaining({
      priceLower: expect.any(Number),
      priceUpper: expect.any(Number),
    }));
    expect(finding!.suggestedRange!.priceUpper).toBeGreaterThan(finding!.suggestedRange!.priceLower);
  });

  it.each([
    ["Raydium", "raydium-clmm", { mode: "tick", tickLower: -10, tickUpper: -1, currentTick: 1 }, { tickSpacing: 1, tickCurrent: 1 }],
    ["Orca", "orca-whirlpool", { mode: "price", lower: 0.999, upper: 1.0, current: 1.0001 }, { tickCurrent: 1, tickSpacing: 1 }],
    ["Byreal", "byreal-clmm", { mode: "price", lower: 0.999, upper: 1.0, current: 1.0001 }, { tickCurrent: 1, tickSpacing: 1 }],
    ["Meteora", "meteora-dlmm", { mode: "price", lower: 0.999, upper: 1.0, current: 1.0001 }, { activeBinId: 1, binStep: 1 }],
  ] as const)("centres %s on the 30-day median and picks the width from the range-APR payload", (_name, source, range, native) => {
    const data = suggestionDataFixture();
    const findings = assessPositionWithCache(venuePosition(source, { range, native }), new Map(), data);
    const suggested = findings.find((item) => item.type === "out-of-range-above")!.suggestedRange!;
    expect(suggested.basis).toBe("apr-optimized");
    expect(suggested.centerPrice).toBeCloseTo(1, 3);
    expect(suggested.historyDays).toBe(10);
    expect(suggested.priceLower).toBeLessThanOrEqual(1.0001);
    expect(suggested.priceUpper).toBeGreaterThanOrEqual(1.0001);
    // The same four venues produce the same range from the same history.
    const raydium = assessPositionWithCache(venuePosition("raydium-clmm", {
      range: { mode: "tick", tickLower: -10, tickUpper: -1, currentTick: 1 }, native: { tickSpacing: 1, tickCurrent: 1 },
    }), new Map(), data).find((item) => item.type === "out-of-range-above")!.suggestedRange!;
    expect([suggested.tickLower, suggested.tickUpper]).toEqual([raydium.tickLower, raydium.tickUpper]);
  });

  it("keeps the market-price suggestion, labelled as such, when no history is loaded", () => {
    const finding = assessPositionWithCache(venuePosition("orca-whirlpool", {
      range: { mode: "price", lower: 0.999, upper: 1.0, current: 1.0001 }, native: { tickCurrent: 1, tickSpacing: 1 },
    }), new Map(), undefined).find((item) => item.type === "out-of-range-above")!;
    expect(finding.suggestedRange?.basis).toBe("market");
    expect(finding.suggestedRange?.historicalCoverage).toBeUndefined();
  });

  it("uses the listed price when the position has ticks but no current price", () => {
    const cache = buildPoolMetricsCache([
      pair({ poolAddress: "PoolA", symbolA: "SPCX", symbolB: "SPCXx", priceBPerA: 1.08 }),
    ]);
    const findings = assessPositionWithCache(venuePosition("orca-whirlpool", {
      poolId: "orca-whirlpool:PoolA",
      range: { mode: "price", lower: 0.98, upper: 1.02, current: null },
      native: { tickCurrent: 800, tickSpacing: 1 },
    }), cache);
    expect(findings[0]?.context).toMatchObject({ marketPrice: 1.08 });
    expect(findings[0]?.suggestedRange?.priceLower).toEqual(expect.any(Number));
  });
});

function venuePosition(source: string, over: Pick<UnifiedPosition, "range" | "native"> & Partial<UnifiedPosition>): UnifiedPosition {
  return {
    key: `${source}:mint`,
    source,
    chain: "solana",
    nativeId: "mint",
    poolId: `${source}:PoolA`,
    tokenA: { id: "a", symbol: "SPCX", decimals: 6 },
    tokenB: { id: "b", symbol: "SPCXx", decimals: 6 },
    rangeStatus: "above",
    liquidity: "1000",
    valueUsd: 10,
    ...over,
  } as UnifiedPosition;
}
