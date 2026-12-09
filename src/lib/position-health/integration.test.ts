import { describe, it, expect } from "vitest";
import {
  assessUnifiedPosition,
  getMostCriticalFinding,
  hasCriticalIssues,
  hasWarnings,
} from "./integration";
import type { UnifiedPosition } from "@/lib/unified-positions/model";

function mockUnifiedPosition(overrides: Partial<UnifiedPosition> = {}): UnifiedPosition {
  return {
    key: "test:123",
    source: "raydium-clmm",
    chain: "solana",
    nativeId: "123",
    poolId: "pool123",
    tokenA: { id: "A", symbol: "SPCX", decimals: 6 },
    tokenB: { id: "B", symbol: "SPCXx", decimals: 6 },
    range: {
      mode: "price",
      lower: 0.999,
      upper: 1.001,
      current: 1.0,
    },
    rangeStatus: "in",
    liquidity: "1000000",
    native: {},
    ...overrides,
  } as UnifiedPosition;
}

describe("assessUnifiedPosition", () => {
  it("assesses a healthy position with sufficient metrics", () => {
    const position = mockUnifiedPosition({
      range: {
        mode: "price",
        lower: 0.995,
        upper: 1.005,
        current: 1.0,
      },
    });
    const poolData = {
      currentPrice: 1.0,
      tvlUsd: 10000,
      fees24hUsd: 50,
      feeTierBps: 25,
    };

    const findings = assessUnifiedPosition(position, poolData);

    // No critical findings for a healthy position with good TVL and fees
    expect(findings.every((f) => f.severity !== "critical")).toBe(true);
  });

  it("detects out of range positions", () => {
    const position = mockUnifiedPosition({
      range: {
        mode: "price",
        lower: 1.0,
        upper: 1.001,
        current: 1.005,
      },
      rangeStatus: "above",
    });
    const poolData = {
      currentPrice: 1.005,
      tvlUsd: 10000,
      fees24hUsd: 50,
      feeTierBps: 25,
    };

    const findings = assessUnifiedPosition(position, poolData);

    expect(findings.length).toBeGreaterThan(0);
    const firstFinding = findings[0];
    expect(firstFinding).toBeDefined();
    if (firstFinding) {
      expect(firstFinding.type).toBe("out-of-range-above");
      expect(firstFinding.severity).toBe("critical");
    }
  });

  it("detects dead pools when position has significant share", () => {
    const position = mockUnifiedPosition({
      valueUsd: 100, // 100/500 = 20% of pool
    });
    const poolData = {
      currentPrice: 1.0,
      tvlUsd: 500, // Low TVL
      fees24hUsd: 0.1, // Low fees
      feeTierBps: 25,
    };

    const findings = assessUnifiedPosition(position, poolData);

    expect(findings.length).toBeGreaterThan(0);
    expect(findings.some((f) => f.type === "dead-pool")).toBe(true);
  });

  it("skips closed positions", () => {
    const position = mockUnifiedPosition({
      liquidity: "0",
      rangeStatus: "above",
    });
    const poolData = {
      currentPrice: 1.0,
      tvlUsd: 10000,
      fees24hUsd: 50,
      feeTierBps: 25,
    };

    const findings = assessUnifiedPosition(position, poolData);

    expect(findings.length).toBe(0);
  });

  it("handles missing current price gracefully", () => {
    const position = mockUnifiedPosition({
      range: {
        mode: "price",
        lower: 0.999,
        upper: 1.001,
        current: null,
      },
    });
    const poolData = {
      tvlUsd: 10000,
      fees24hUsd: 50,
      feeTierBps: 25,
    };

    const findings = assessUnifiedPosition(position, poolData);

    // No price-dependent findings without current price
    expect(findings.every((f) => !f.type.startsWith("out-of-range"))).toBe(true);
  });

  it("respects custom config", () => {
    const position = mockUnifiedPosition({
      valueUsd: 300, // 300/1500 = 20% of pool
    });
    const poolData = {
      currentPrice: 1.0,
      tvlUsd: 1500, // Above default threshold (1000) but below custom (2000)
      fees24hUsd: 50,
      feeTierBps: 25,
    };

    const findings = assessUnifiedPosition(position, poolData, {
      minTvlUsd: 2000,
    });

    expect(findings.some((f) => f.type === "dead-pool")).toBe(true);
  });
});

describe("getMostCriticalFinding", () => {
  it("returns null for empty findings", () => {
    expect(getMostCriticalFinding([])).toBeNull();
  });

  it("returns the first (most critical) finding", () => {
    const findings = [
      { type: "out-of-range-above" as const, severity: "critical" as const, reason: "Critical" },
      { type: "dead-pool" as const, severity: "info" as const, reason: "Info" },
    ];

    const critical = getMostCriticalFinding(findings);

    expect(critical).toBeDefined();
    expect(critical).not.toBeNull();
    if (critical) {
      expect(critical.severity).toBe("critical");
      expect(critical.type).toBe("out-of-range-above");
    }
  });
});

describe("hasCriticalIssues", () => {
  it("returns true when critical findings exist", () => {
    const findings = [
      { type: "out-of-range-above" as const, severity: "critical" as const, reason: "Critical" },
    ];

    expect(hasCriticalIssues(findings)).toBe(true);
  });

  it("returns false when no critical findings exist", () => {
    const findings = [{ type: "dead-pool" as const, severity: "info" as const, reason: "Info" }];

    expect(hasCriticalIssues(findings)).toBe(false);
  });

  it("returns false for empty findings", () => {
    expect(hasCriticalIssues([])).toBe(false);
  });
});

describe("hasWarnings", () => {
  it("returns true when warnings exist", () => {
    const findings = [
      { type: "near-edge-above" as const, severity: "warning" as const, reason: "Warning" },
    ];

    expect(hasWarnings(findings)).toBe(true);
  });

  it("returns false when no warnings exist", () => {
    const findings = [
      { type: "out-of-range-above" as const, severity: "critical" as const, reason: "Critical" },
    ];

    expect(hasWarnings(findings)).toBe(false);
  });

  it("returns false for empty findings", () => {
    expect(hasWarnings([])).toBe(false);
  });
});
