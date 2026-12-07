import { describe, expect, it } from "vitest";
import type { RwaPairRow } from "@/lib/rwa-pairs";
import { buildPoolMetricsCache, lookupPoolMetrics } from "./portfolio-integration";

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
