import { describe, expect, it } from "vitest";
import type { RwaPairRow } from "@/lib/rwa-pairs";
import type { UnifiedPosition } from "@/lib/unified-positions/model";
import { assessPositionWithCache, buildPoolMetricsCache, lookupPoolMetrics } from "./portfolio-integration";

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
});
