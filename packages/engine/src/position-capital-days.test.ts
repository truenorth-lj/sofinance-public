import { describe, expect, it } from "vitest";
import {
  ASSUMPTIONS_LABEL,
  TOKEN_NATIVE_ASSUMPTIONS,
  computePositionPerformance,
  computeTokenNativeMetrics,
  feeAprFromCapitalDays,
  feeAprFromRatio,
  sideUsd,
  timeWeightedCapitalDays,
  type CapitalFlow,
  type CapitalTimeline,
  type TokenSideAmounts,
} from "./position-performance-math";

const DAY = 86_400;
const T0 = 1_790_985_600;
const usdc = (n: number): TokenSideAmounts => ({ a: 0n, b: BigInt(Math.round(n * 1e6)) });
const none: TokenSideAmounts = { a: 0n, b: 0n };
const flow = (day: number, dep: number, wd = 0): CapitalFlow => ({ time: T0 + day * DAY, deposited: usdc(dep), withdrawnPrincipal: usdc(wd) });
const timeline = (days: number, flows: CapitalFlow[]): CapitalTimeline => ({ startSeconds: T0, endSeconds: T0 + days * DAY, flows });
const usd = (s: TokenSideAmounts) => sideUsd(s, 6, 6, 1, 1);

function perf(opts: {
  days: number;
  flows: CapitalFlow[];
  deposited: number;
  withdrawn?: number;
  fees: number;
  liquidity?: number;
  timeline?: boolean;
}) {
  return computePositionPerformance({
    deposited: usdc(opts.deposited),
    withdrawnPrincipal: usdc(opts.withdrawn ?? 0),
    feesCollected: usdc(opts.fees),
    liquidityAmounts: usdc(opts.liquidity ?? opts.deposited - (opts.withdrawn ?? 0)),
    uncollectedFees: none,
    holdingSeconds: opts.days * DAY,
    capitalTimeline: opts.timeline === false ? undefined : timeline(opts.days, opts.flows),
    usdPerRawUnitA: 1,
    usdPerRawUnitB: 1,
    decimalsA: 6,
    decimalsB: 6,
  });
}

describe("timeWeightedCapitalDays", () => {
  it("single deposit = deposited × days", () => {
    expect(timeWeightedCapitalDays(timeline(10, [flow(0, 100)]), usd)).toBeCloseTo(1000, 9);
  });

  it("an add counts only from its own timestamp", () => {
    // 100 for 30 days + 9900 for 1 day
    expect(timeWeightedCapitalDays(timeline(31, [flow(0, 100), flow(30, 9900)]), usd)).toBeCloseTo(100 * 30 + 10_000 * 1, 9);
  });

  it("a partial withdraw reduces the running capital from that time", () => {
    // 1000 for 10 days, then 600 withdrawn: 400 for 10 more days
    expect(timeWeightedCapitalDays(timeline(20, [flow(0, 1000), flow(10, 0, 600)]), usd)).toBeCloseTo(10_000 + 4_000, 9);
  });

  it("floors capital at zero when withdrawals exceed recorded deposits (truncated early history)", () => {
    // 50 deposited, 80 withdrawn at day 5 → 0 from then on, then 20 added at day 8
    const days = timeWeightedCapitalDays(timeline(10, [flow(0, 50), flow(5, 0, 80), flow(8, 20)]), usd);
    expect(days).toBeCloseTo(50 * 5 + 0 * 3 + 20 * 2, 9);
  });

  it("returns null for empty / zero-length / unvaluable windows without NaN or Infinity", () => {
    expect(timeWeightedCapitalDays(timeline(10, []), usd)).toBeNull();
    expect(timeWeightedCapitalDays({ startSeconds: T0, endSeconds: T0, flows: [flow(0, 100)] }, usd)).toBeNull();
    expect(timeWeightedCapitalDays({ startSeconds: T0, endSeconds: T0 - 5, flows: [flow(0, 100)] }, usd)).toBeNull();
    expect(timeWeightedCapitalDays(timeline(10, [flow(0, 100)]), () => null)).toBeNull();
    expect(timeWeightedCapitalDays(timeline(10, [flow(0, 100)]), () => Number.NaN)).toBeNull();
    // fully withdrawn on day 0 → no capital-days at all
    expect(timeWeightedCapitalDays(timeline(10, [flow(0, 100), flow(0, 0, 100)]), usd)).toBeNull();
  });

  it("an emptied position integrates only to its close time when the window ends there", () => {
    const closed: CapitalTimeline = { startSeconds: T0, endSeconds: T0 + 4 * DAY, flows: [flow(0, 100), flow(4, 0, 100)] };
    expect(timeWeightedCapitalDays(closed, usd)).toBeCloseTo(400, 9);
    // even if the window ran on to day 30, the zero capital adds nothing
    expect(timeWeightedCapitalDays({ ...closed, endSeconds: T0 + 30 * DAY }, usd)).toBeCloseTo(400, 9);
  });

  it("clamps out-of-order and out-of-window flows", () => {
    const out = timeWeightedCapitalDays(timeline(10, [flow(5, 0, 0), flow(0, 100), flow(20, 1_000_000)]), usd);
    // 100 for 10 days; the day-20 add is clamped to the end and contributes nothing
    expect(out).toBeCloseTo(1000, 9);
  });
});

describe("feeAprFromCapitalDays", () => {
  it("matches the legacy ratio when capital-days = deposited × holdingDays", () => {
    expect(feeAprFromCapitalDays(2, 100 * 10, 10)).toBeCloseTo(feeAprFromRatio(2, 100, 10)!, 12);
  });
  it("is null for young positions, non-positive capital and non-finite inputs", () => {
    expect(feeAprFromCapitalDays(2, 1000, 0.5)).toBeNull();
    expect(feeAprFromCapitalDays(2, 1000, null)).toBeNull();
    expect(feeAprFromCapitalDays(2, null, 10)).toBeNull();
    expect(feeAprFromCapitalDays(2, 0, 10)).toBeNull();
    expect(feeAprFromCapitalDays(2, -5, 10)).toBeNull();
    expect(feeAprFromCapitalDays(Number.NaN, 1000, 10)).toBeNull();
    expect(feeAprFromCapitalDays(2, Number.POSITIVE_INFINITY, 10)).toBeNull();
    expect(feeAprFromCapitalDays(Number.MAX_VALUE, 1e-300, 10)).toBeNull();
  });
});

describe("computePositionPerformance with a capital timeline", () => {
  it("single deposit matches the legacy formula exactly", () => {
    const withTimeline = perf({ days: 10, flows: [flow(0, 100)], deposited: 100, fees: 2 });
    const legacy = perf({ days: 10, flows: [], deposited: 100, fees: 2, timeline: false });
    expect(withTimeline.feeOnlyAprPct).toBeCloseTo(73, 9); // 2/100 × 365/10 × 100
    expect(withTimeline.feeOnlyAprPct).toBeCloseTo(legacy.feeOnlyAprPct!, 9);
  });

  it("a small first deposit and a large late add give the real ~20% APR, not ~1%", () => {
    // $100 on day 0, $9,900 on day 30, evaluated day 31. Fees: 100×30d at 20% + 10,000×1d at 20%.
    const dailyRate = 0.2 / 365;
    const fees = (100 * 30 + 10_000 * 1) * dailyRate;
    const m = perf({ days: 31, flows: [flow(0, 100), flow(30, 9900)], deposited: 10_000, fees });
    expect(m.feeOnlyAprPct).toBeCloseTo(20, 4); // fees are rounded to 1e-6 USDC
    const legacy = perf({ days: 31, flows: [], deposited: 10_000, fees, timeline: false });
    expect(legacy.feeOnlyAprPct).toBeLessThan(2);
  });

  it("a partial withdraw lowers capital-days and raises the APR for the same fees", () => {
    const keep = perf({ days: 20, flows: [flow(0, 1000)], deposited: 1000, fees: 10 });
    const trimmed = perf({ days: 20, flows: [flow(0, 1000), flow(10, 0, 600)], deposited: 1000, withdrawn: 600, fees: 10 });
    // 10 / 14,000 capital-days × 36,500
    expect(trimmed.feeOnlyAprPct).toBeCloseTo((10 / 14_000) * 36_500, 9);
    expect(trimmed.feeOnlyAprPct!).toBeGreaterThan(keep.feeOnlyAprPct!);
  });

  it("is null (no NaN / Infinity) for zero duration, a fresh position, zero capital and missing prices", () => {
    expect(perf({ days: 0, flows: [flow(0, 100)], deposited: 100, fees: 1 }).feeOnlyAprPct).toBeNull();
    expect(perf({ days: 0.5, flows: [flow(0, 100)], deposited: 100, fees: 1 }).feeOnlyAprPct).toBeNull();
    expect(perf({ days: 10, flows: [], deposited: 100, fees: 1 }).feeOnlyAprPct).toBeNull();
    expect(perf({ days: 10, flows: [flow(0, 100), flow(0, 0, 100)], deposited: 100, withdrawn: 100, fees: 1, liquidity: 0 }).feeOnlyAprPct).toBeNull();
    const noPrice = computePositionPerformance({
      deposited: usdc(100), withdrawnPrincipal: none, feesCollected: usdc(1), liquidityAmounts: usdc(100), uncollectedFees: none,
      holdingSeconds: 10 * DAY, capitalTimeline: timeline(10, [flow(0, 100)]), decimalsA: 6, decimalsB: 6,
    });
    expect(noPrice.feeOnlyAprPct).toBeNull();
  });

  it("describes time-weighted average capital in the assumptions", () => {
    const text = `${ASSUMPTIONS_LABEL} ${TOKEN_NATIVE_ASSUMPTIONS}`;
    expect(text).toMatch(/time-weighted average capital/);
    expect(text).not.toMatch(/feesEarned \/ deposited × 365 \/ holdingDays × 100 \(TE/);
  });
});

describe("computeTokenNativeMetrics with a capital timeline (token-equivalent + per-side)", () => {
  const base = {
    withdrawnPrincipal: none,
    uncollectedFees: none,
    holdingDays: 31,
    decimalsA: 6,
    decimalsB: 6,
    tickCurrent: 0,
    sameAssetWrap: true,
    wrappedSide: "A" as const,
    plainSymbol: "FOO",
    wrappedSymbol: "FOOx",
    symbolA: "FOOx",
    symbolB: "FOO",
  };

  it("uses the same capital-days in TE as the USD path and per side", () => {
    const fees = usdc(((100 * 30 + 10_000) * 0.2) / 365);
    const tn = computeTokenNativeMetrics({
      ...base,
      deposited: usdc(10_000),
      feesCollected: fees,
      liquidityAmounts: usdc(10_000),
      capitalTimeline: timeline(31, [flow(0, 100), flow(30, 9900)]),
    });
    expect(tn.tokenEquivalent?.metrics.feeOnlyAprPct).toBeCloseTo(20, 4);
    expect(tn.perSideFeeAprPct.b).toBeCloseTo(20, 4);
    expect(tn.perSideFeeAprPct.a).toBeNull();
  });

  it("without a timeline keeps the single-deposit form", () => {
    const tn = computeTokenNativeMetrics({
      ...base,
      deposited: usdc(100),
      feesCollected: usdc(2),
      liquidityAmounts: usdc(100),
      holdingDays: 10,
    });
    expect(tn.tokenEquivalent?.metrics.feeOnlyAprPct).toBeCloseTo(73, 9);
    expect(tn.perSideFeeAprPct.b).toBeCloseTo(73, 9);
  });
});
