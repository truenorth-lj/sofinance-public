import { describe, expect, it } from "vitest";
import { averageMultipleCapPct, capRangeEstimate, MAX_POOL_AVERAGE_APR_MULTIPLE, poolLpFeesPerDayUsd } from "./estimate-policy";
import { payloadFixture } from "./payload.fixture";
import type { RangeAprEstimate } from "./range-apr";

const ok = (aprPct: number): RangeAprEstimate => ({ status: "ok", aprPct, inRangeVolumePct: 100, feesPerDayUsd: aprPct / 100 * 100 / 365 });

// payloadFixture: $1,000/d volume, 5 bps, 84% to LPs, $1M TVL -> $0.42/d to LPs, 0.01533% average APR.
describe("capRangeEstimate", () => {
  const payload = payloadFixture();
  const average = 0.42 * 365 / 1e6 * 100;

  it("derives the pool average from fees and the real TVL", () => {
    expect(poolLpFeesPerDayUsd(payload)).toBeCloseTo(0.42, 10);
    expect(averageMultipleCapPct(payload)).toBeCloseTo(average * MAX_POOL_AVERAGE_APR_MULTIPLE, 10);
  });

  it("holds an estimate to the multiple of the pool average, and keeps fees per day consistent", () => {
    const capped = capRangeEstimate(payload, ok(500)) as Extract<RangeAprEstimate, { status: "ok" }>;
    expect(capped.aprPct).toBeCloseTo(average * MAX_POOL_AVERAGE_APR_MULTIPLE, 10);
    expect(capped.feesPerDayUsd).toBeCloseTo(capped.aprPct / 100 * 100 / 365, 10);
    expect(capped.capped).toBe(true);
  });

  it("leaves a plausible estimate untouched (same object)", () => {
    const estimate = ok(average * 3);
    expect(capRangeEstimate(payload, estimate)).toBe(estimate);
  });

  it("still bounds by all the fees the pool paid when the TVL is unknown", () => {
    const noTvl = payloadFixture({ pool: { ...payload.pool, tvlUsd: null } });
    expect(averageMultipleCapPct(noTvl)).toBeNull();
    const capped = capRangeEstimate(noTvl, ok(1e9)) as Extract<RangeAprEstimate, { status: "ok" }>;
    expect(capped.aprPct).toBeCloseTo(0.42 * 365 / 100 * 100, 6); // all $0.42/d on a $100 deposit
  });

  it("does not turn an unavailable estimate into a number", () => {
    const unavailable: RangeAprEstimate = { status: "unavailable", reason: "thin-liquidity" };
    expect(capRangeEstimate(payload, unavailable)).toBe(unavailable);
  });
});
