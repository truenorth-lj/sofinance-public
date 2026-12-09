import { describe, it, expect } from "vitest";
import { NEAR_EDGE_RANGE_FRACTION } from "@/lib/near-edge-fraction";
import {
  assessPosition,
  DEFAULT_HEALTH_CONFIG,
  type PoolMetrics,
  type PriceHistory,
  type AlternativePool,
} from "./assess";
import type { UnifiedPosition } from "@/lib/unified-positions/model";

// Helper to create a minimal position for testing
function mockPosition(
  overrides: Partial<UnifiedPosition> = {},
): Pick<UnifiedPosition, "range" | "rangeStatus" | "tokenA" | "tokenB" | "liquidity" | "valueUsd"> {
  return {
    range: {
      mode: "price",
      lower: 0.9995,
      upper: 1.0005,
      current: 1.0,
    },
    rangeStatus: "in",
    tokenA: { id: "A", symbol: "SPCX", decimals: 6 },
    tokenB: { id: "B", symbol: "SPCXx", decimals: 6 },
    liquidity: "1000000",
    valueUsd: 1000, // Default position value
    ...overrides,
  } as Pick<UnifiedPosition, "range" | "rangeStatus" | "tokenA" | "tokenB" | "liquidity" | "valueUsd">;
}

function mockPool(overrides: Partial<PoolMetrics> = {}): PoolMetrics {
  return {
    poolId: "test-pool",
    protocol: "raydium-clmm",
    currentPrice: 1.0,
    tvlUsd: 10000,
    fees24hUsd: 50,
    feeTierBps: 25,
    ...overrides,
  };
}

describe("assessPosition - out of range", () => {
  it("detects position above range", () => {
    const position = mockPosition({
      range: {
        mode: "price",
        lower: 0.999,
        upper: 1.001,
        current: 1.005,
      },
      rangeStatus: "above",
    });
    const pool = mockPool({
      currentPrice: 1.005,
      symbolA: "SPCX",
      symbolB: "SPCXx",
      sqrtPriceX64: "18446744073709551616",
      tickCurrent: 500,
      tickSpacing: 1,
    });

    const findings = assessPosition(position, pool);

    expect(findings.length).toBeGreaterThan(0);
    const outOfRange = findings.find((f) => f.type === "out-of-range-above");
    expect(outOfRange).toBeDefined();
    expect(outOfRange?.severity).toBe("critical");
    expect(outOfRange?.reason).toBe("Price 1.005 is above your range (0.9990–1.001)");
  });

  it("detects position below range", () => {
    const position = mockPosition({
      range: {
        mode: "price",
        lower: 1.001,
        upper: 1.005,
        current: 0.999,
      },
      rangeStatus: "below",
    });
    const pool = mockPool({ currentPrice: 0.999 });

    const findings = assessPosition(position, pool);

    const outOfRange = findings.find((f) => f.type === "out-of-range-below");
    expect(outOfRange).toBeDefined();
    expect(outOfRange?.severity).toBe("critical");
  });

  it("suggests a rebalanced range for same-asset pairs", () => {
    const position = mockPosition({
      range: {
        mode: "price",
        lower: 1.0,
        upper: 1.0004,
        current: 1.00053,
      },
      rangeStatus: "above",
    });
    const pool = mockPool({
      currentPrice: 1.00053,
      symbolA: "SPCX",
      symbolB: "SPCXx",
      sqrtPriceX64: "18446744073709551616",
      tickCurrent: 530,
      tickSpacing: 1,
      multiplierA: 1,
      multiplierB: 1,
    });

    const findings = assessPosition(position, pool);

    const outOfRange = findings.find((f) => f.type === "out-of-range-above");
    expect(outOfRange?.suggestedRange).toBeDefined();
    if (outOfRange?.suggestedRange) {
      expect(outOfRange.suggestedRange.priceLower).toBeGreaterThan(0);
      expect(outOfRange.suggestedRange.priceUpper).toBeGreaterThan(outOfRange.suggestedRange.priceLower);
    }
  });

  it("skips closed positions", () => {
    const position = mockPosition({
      liquidity: "0",
      rangeStatus: "above",
    });
    const pool = mockPool();

    const findings = assessPosition(position, pool);

    expect(findings.length).toBe(0);
  });
});

describe("assessPosition - near edge", () => {
  it("detects price near lower edge", () => {
    const position = mockPosition({
      range: {
        mode: "price",
        lower: 0.999,
        upper: 1.005,
        current: 0.9992, // Within 20 bps of lower
      },
      rangeStatus: "in",
    });
    const pool = mockPool({ currentPrice: 0.9992 });

    const findings = assessPosition(position, pool, undefined, undefined, {
      nearEdgeFraction: 0.2,
    });

    const nearEdge = findings.find((f) => f.type === "near-edge-below");
    expect(nearEdge).toBeDefined();
    expect(nearEdge?.severity).toBe("warning");
    expect(nearEdge?.reason).toContain("from your lower bound");
  });

  it("detects price near upper edge", () => {
    const position = mockPosition({
      range: {
        mode: "price",
        lower: 0.995,
        upper: 1.001,
        current: 1.0008, // Within 20 bps of upper
      },
      rangeStatus: "in",
    });
    const pool = mockPool({ currentPrice: 1.0008 });

    const findings = assessPosition(position, pool, undefined, undefined, {
      nearEdgeFraction: 0.2,
    });

    const nearEdge = findings.find((f) => f.type === "near-edge-above");
    expect(nearEdge).toBeDefined();
    expect(nearEdge?.severity).toBe("warning");
    expect(nearEdge?.reason).toContain("from your upper bound");
  });

  it("does not trigger when price is comfortably in range", () => {
    const position = mockPosition({
      range: {
        mode: "price",
        lower: 0.995,
        upper: 1.005,
        current: 1.0,
      },
      rangeStatus: "in",
    });
    const pool = mockPool({ currentPrice: 1.0 });

    const findings = assessPosition(position, pool);

    const nearEdge = findings.find((f) => f.type.startsWith("near-edge"));
    expect(nearEdge).toBeUndefined();
  });

  it("warns only inside the shared 10% of the range width", () => {
    expect(DEFAULT_HEALTH_CONFIG.nearEdgeFraction).toBe(NEAR_EDGE_RANGE_FRACTION);
    expect(NEAR_EDGE_RANGE_FRACTION).toBe(0.1);
    const band = { mode: "price" as const, lower: 1, upper: 2 };
    const clear = assessPosition(
      mockPosition({ range: { ...band, current: 1.88 }, rangeStatus: "in" }),
      mockPool({ currentPrice: 1.88 }),
    );
    expect(clear.find((f) => f.type.startsWith("near-edge"))).toBeUndefined();
    const close = assessPosition(
      mockPosition({ range: { ...band, current: 1.92 }, rangeStatus: "in" }),
      mockPool({ currentPrice: 1.92 }),
    );
    const near = close.find((f) => f.type === "near-edge-above");
    expect(near?.reason).toContain("of the range width");
  });
});

describe("assessPosition - narrow coverage", () => {
  it("detects narrow ranges with poor historical coverage", () => {
    const position = mockPosition({
      range: {
        mode: "price",
        lower: 0.9995,
        upper: 1.0005,
        current: 1.0,
      },
      rangeStatus: "in",
    });
    const pool = mockPool();

    // Simulate price history where only 30% was in range
    const history: PriceHistory = {
      prices: [
        [1, 0.998], // out of range
        [2, 0.999], // out of range
        [3, 1.0], // in range
        [4, 1.001], // out of range
        [5, 0.997], // out of range
        [6, 1.0], // in range
        [7, 0.996], // out of range
        [8, 1.002], // out of range
        [9, 1.0001], // in range
        [10, 0.995], // out of range
      ],
      period: "72h",
    };

    const findings = assessPosition(position, pool, history, undefined, {
      minCoveragePct: 0.5,
    });

    const coverage = findings.find((f) => f.type === "narrow-coverage");
    expect(coverage).toBeDefined();
    expect(coverage?.severity).toBe("warning");
    expect(coverage?.reason).toContain("30%");
    expect(coverage?.reason).toContain("72h");
  });

  it("does not trigger when coverage is good", () => {
    const position = mockPosition({
      range: {
        mode: "price",
        lower: 0.995,
        upper: 1.005,
        current: 1.0,
      },
      rangeStatus: "in",
    });
    const pool = mockPool();

    // All prices in range
    const history: PriceHistory = {
      prices: [
        [1, 1.0],
        [2, 1.001],
        [3, 0.999],
        [4, 1.002],
        [5, 0.998],
      ],
      period: "72h",
    };

    const findings = assessPosition(position, pool, history);

    const coverage = findings.find((f) => f.type === "narrow-coverage");
    expect(coverage).toBeUndefined();
  });

  it("handles empty price history gracefully", () => {
    const position = mockPosition();
    const pool = mockPool();
    const history: PriceHistory = { prices: [], period: "72h" };

    const findings = assessPosition(position, pool, history);

    const coverage = findings.find((f) => f.type === "narrow-coverage");
    expect(coverage).toBeUndefined();
  });
});

describe("assessPosition - dead pool", () => {
  it("detects pools with very low TVL when position has significant share", () => {
    const position = mockPosition({
      valueUsd: 100, // Position is 100/500 = 20% of pool
    });
    const pool = mockPool({
      tvlUsd: 500, // Below threshold
      fees24hUsd: 10,
    });

    const findings = assessPosition(position, pool);

    const dead = findings.find((f) => f.type === "dead-pool");
    expect(dead).toBeDefined();
    expect(dead?.severity).toBe("info");
    expect(dead?.reason).toContain("Low activity");
  });

  it("detects pools with very low fees when position has significant share", () => {
    const position = mockPosition({
      valueUsd: 1000, // Position is 1000/5000 = 20% of pool
    });
    const pool = mockPool({
      tvlUsd: 5000,
      fees24hUsd: 0.1, // Below threshold
    });

    const findings = assessPosition(position, pool);

    const dead = findings.find((f) => f.type === "dead-pool");
    expect(dead).toBeDefined();
  });

  it("does not trigger for healthy pools", () => {
    const position = mockPosition({
      valueUsd: 2000, // Even with significant share
    });
    const pool = mockPool({
      tvlUsd: 10000,
      fees24hUsd: 50,
    });

    const findings = assessPosition(position, pool);

    const dead = findings.find((f) => f.type === "dead-pool");
    expect(dead).toBeUndefined();
  });

  it("does not trigger when position has insignificant pool share", () => {
    const position = mockPosition({
      valueUsd: 10, // Position is 10/500 = 2% of pool (below 10% threshold)
    });
    const pool = mockPool({
      tvlUsd: 500, // Low TVL
      fees24hUsd: 0.1, // Low fees
    });

    const findings = assessPosition(position, pool);

    const dead = findings.find((f) => f.type === "dead-pool");
    expect(dead).toBeUndefined(); // Should not warn for small positions in dead pools
  });
});

describe("assessPosition - better pool", () => {
  it("detects significantly better alternative pools", () => {
    const position = mockPosition();
    const pool = mockPool({
      tvlUsd: 10000,
      fees24hUsd: 10, // 0.1% daily yield
    });

    const alternatives: AlternativePool[] = [
      {
        poolId: "better-pool",
        protocol: "meteora-dlmm",
        tvlUsd: 10000,
        fees24hUsd: 25, // 0.25% daily yield (2.5x better)
        feeTierBps: 25,
      },
    ];

    const findings = assessPosition(position, pool, undefined, alternatives);

    const better = findings.find((f) => f.type === "better-pool");
    expect(better).toBeDefined();
    expect(better?.severity).toBe("info");
    expect(better?.alternativePool).toBeDefined();
    expect(better?.alternativePool?.protocol).toBe("meteora-dlmm");
  });

  it("does not trigger for marginally better pools", () => {
    const position = mockPosition();
    const pool = mockPool({
      tvlUsd: 10000,
      fees24hUsd: 10,
    });

    const alternatives: AlternativePool[] = [
      {
        poolId: "slightly-better",
        protocol: "orca-whirlpool",
        tvlUsd: 10000,
        fees24hUsd: 15, // Only 1.5x better
        feeTierBps: 25,
      },
    ];

    const findings = assessPosition(position, pool, undefined, alternatives, {
      betterPoolThreshold: 2.0,
    });

    const better = findings.find((f) => f.type === "better-pool");
    expect(better).toBeUndefined();
  });

  it("handles pools without fee data gracefully", () => {
    const position = mockPosition();
    const pool = mockPool({
      tvlUsd: 10000,
      fees24hUsd: null,
    });

    const alternatives: AlternativePool[] = [
      {
        poolId: "alt",
        protocol: "meteora-dlmm",
        tvlUsd: 10000,
        fees24hUsd: 50,
        feeTierBps: 25,
      },
    ];

    const findings = assessPosition(position, pool, undefined, alternatives);

    const better = findings.find((f) => f.type === "better-pool");
    expect(better).toBeUndefined();
  });
});

describe("assessPosition - multiple findings", () => {
  it("returns findings sorted by severity", () => {
    const position = mockPosition({
      range: {
        mode: "price",
        lower: 1.0,
        upper: 1.001,
        current: 1.005, // Out of range
      },
      rangeStatus: "above",
      valueUsd: 100, // 100/500 = 20% of pool
    });
    const pool = mockPool({
      tvlUsd: 500, // Dead pool
      fees24hUsd: 0.1,
    });

    const findings = assessPosition(position, pool);

    expect(findings.length).toBeGreaterThan(1);
    // Critical findings first
    expect(findings[0]?.severity).toBe("critical");
    // Info findings last
    const lastFinding = findings[findings.length - 1];
    expect(lastFinding?.severity).toBe("info");
  });

  it("combines all applicable findings", () => {
    const position = mockPosition({
      range: {
        mode: "price",
        lower: 0.995,
        upper: 1.001,
        current: 1.0008, // Near upper edge
      },
      rangeStatus: "in",
      valueUsd: 100, // 100/500 = 20% of pool
    });
    const pool = mockPool({
      tvlUsd: 500, // Dead pool
      fees24hUsd: 0.1,
      currentPrice: 1.0008,
    });

    const history: PriceHistory = {
      prices: Array.from({ length: 100 }, (_, i) => [i, 0.98 + Math.random() * 0.04] as [number, number]), // Mostly out of range
      period: "72h",
    };

    const alternatives: AlternativePool[] = [
      {
        poolId: "better",
        protocol: "meteora-dlmm",
        tvlUsd: 10000,
        fees24hUsd: 50,
        feeTierBps: 25,
      },
    ];

    const findings = assessPosition(position, pool, history, alternatives, {
      nearEdgeFraction: 0.2,
      minCoveragePct: 0.5,
    });

    // Should find near-edge, narrow-coverage, dead-pool, and better-pool
    expect(findings.length).toBeGreaterThanOrEqual(2);
    const findingTypes = findings.map((f) => f.type);
    expect(findingTypes.some((t) => t.startsWith("near-edge"))).toBe(true);
    expect(findingTypes.some((t) => t === "dead-pool")).toBe(true);
  });
});

describe("assessPosition - tick mode positions", () => {
  it("skips price-based checks for tick-mode ranges", () => {
    const position = mockPosition({
      range: {
        mode: "tick",
        tickLower: -10,
        tickUpper: 10,
        currentTick: 100, // Out of range
      },
      rangeStatus: "above",
    });
    const pool = mockPool();

    const findings = assessPosition(position, pool);

    // Should not generate out-of-range finding for tick mode
    const outOfRange = findings.find((f) => f.type.startsWith("out-of-range"));
    expect(outOfRange).toBeUndefined();
  });
});

describe("assessPosition - edge cases", () => {
  it("handles null current price gracefully", () => {
    const position = mockPosition({
      range: {
        mode: "price",
        lower: 0.999,
        upper: 1.001,
        current: null,
      },
      rangeStatus: "in",
    });
    const pool = mockPool();

    const findings = assessPosition(position, pool);

    // Should not crash, but won't generate price-dependent findings
    expect(findings).toBeDefined();
    const priceFindings = findings.filter((f) =>
      ["out-of-range-above", "out-of-range-below", "near-edge-above", "near-edge-below"].includes(f.type),
    );
    expect(priceFindings.length).toBe(0);
  });

  it("handles missing pool metrics gracefully", () => {
    const position = mockPosition();
    const pool = mockPool({
      tvlUsd: null,
      fees24hUsd: null,
    });

    const findings = assessPosition(position, pool);

    // Should not crash
    expect(findings).toBeDefined();
  });

  it("respects custom config overrides", () => {
    const position = mockPosition();
    const pool = mockPool({
      tvlUsd: 1500, // Above default threshold (1000)
      fees24hUsd: 0.3, // Below default threshold (0.5)
    });

    const findings = assessPosition(position, pool, undefined, undefined, {
      minTvlUsd: 2000, // Raise threshold
      minFees24hUsd: 0.1, // Lower threshold
    });

    const dead = findings.find((f) => f.type === "dead-pool");
    expect(dead).toBeDefined(); // Should trigger because TVL is below 2000
  });
});
