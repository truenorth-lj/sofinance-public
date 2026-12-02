import { describe, expect, it } from "vitest";
import { computePositionPerformance } from "@sofinance/engine/position-performance-math";
import { capitalTimelineFromHistory } from "./position-capital-flows";
import { buildRealizedFeeAprSeries } from "./realized-fee-apr-series";

const POSITION = "Pos11111111111111111111111111111111111111";
const POOL = "Pool1111111111111111111111111111111111111";
const OPENED = 1_790_985_600; // 2026-10-03 00:00 UTC
const MID = OPENED + 2 * 86_400;
const NOW = OPENED + 6 * 86_400;

describe("buildRealizedFeeAprSeries", () => {
  it("emits event-day and evaluation-day points and leaves other days out", () => {
    const series = buildRealizedFeeAprSeries({
      history: [
        {
          blockTime: OPENED,
          events: [
            {
              kind: "open",
              poolState: POOL,
              nftOwner: "Own11111111111111111111111111111111111111",
              tickLower: 0,
              tickUpper: 10,
              liquidity: "1",
              amountA: "0",
              amountB: "100000000",
            },
          ],
        },
        {
          blockTime: MID,
          events: [
            {
              kind: "decrease",
              positionNftMint: POSITION,
              liquidity: "0",
              principalA: "0",
              principalB: "0",
              feeA: "0",
              feeB: "1000000",
            },
          ],
        },
      ],
      positionMint: POSITION,
      poolId: POOL,
      evaluatedAt: NOW,
      uncollectedFees: { a: 0n, b: 1_000_000n },
      usdPerRawUnitA: 1,
      usdPerRawUnitB: 1,
      decimalsA: 6,
      decimalsB: 6,
      openedAt: OPENED,
    });

    expect(series.points.map((p) => p.date)).toEqual(["2026-10-03", "2026-10-05", "2026-10-09"]);
    expect(series.points[0]).toMatchObject({ kind: "event", includeUncollected: false, aprPct: null });
    // 1 / 100 * 365 / 2 * 100 = 182.5  (collected only, 2 days)
    expect(series.points[1]?.aprPct).toBeCloseTo(182.5, 6);
    expect(series.points[1]?.includeUncollected).toBe(false);
    // 2 / 100 * 365 / 6 * 100 ≈ 121.666  (collected + uncollected, 6 days)
    expect(series.points[2]?.kind).toBe("evaluation");
    expect(series.points[2]?.includeUncollected).toBe(true);
    expect(series.points[2]?.aprPct).toBeCloseTo((2 / 100) * (365 / 6) * 100, 6);
  });

  it("returns null APR when USD prices are missing rather than inventing token-native points", () => {
    const series = buildRealizedFeeAprSeries({
      history: [
        {
          blockTime: OPENED,
          events: [
            {
              kind: "open",
              poolState: POOL,
              nftOwner: "Own11111111111111111111111111111111111111",
              tickLower: 0,
              tickUpper: 10,
              liquidity: "1",
              amountA: "10",
              amountB: "10",
            },
          ],
        },
      ],
      positionMint: POSITION,
      poolId: POOL,
      evaluatedAt: NOW,
      uncollectedFees: { a: 1n, b: 0n },
      usdPerRawUnitA: null,
      usdPerRawUnitB: null,
      decimalsA: 6,
      decimalsB: 6,
      openedAt: OPENED,
    });
    expect(series.points.length).toBeGreaterThan(0);
    expect(series.points.every((p) => p.aprPct === null)).toBe(true);
  });

  it("does not emit a point for events without a block time", () => {
    const series = buildRealizedFeeAprSeries({
      history: [
        {
          blockTime: null,
          events: [
            {
              kind: "increase",
              positionNftMint: POSITION,
              liquidity: "1",
              amountA: "0",
              amountB: "1",
            },
          ],
        },
      ],
      positionMint: POSITION,
      poolId: POOL,
      evaluatedAt: NOW,
      uncollectedFees: { a: 0n, b: 0n },
      usdPerRawUnitA: 1,
      usdPerRawUnitB: 1,
      decimalsA: 6,
      decimalsB: 6,
      openedAt: null,
    });
    expect(series.points).toEqual([]);
  });

  const OWNER = "Own11111111111111111111111111111111111111";
  const open = (amountB: string) => ({ kind: "open" as const, poolState: POOL, nftOwner: OWNER, tickLower: 0, tickUpper: 10, liquidity: "1", amountA: "0", amountB });
  const add = (amountB: string) => ({ kind: "increase" as const, positionNftMint: POSITION, liquidity: "1", amountA: "0", amountB });
  const remove = (principalB: string, feeB = "0") => ({ kind: "decrease" as const, positionNftMint: POSITION, liquidity: "1", principalA: "0", principalB, feeA: "0", feeB });
  const common = { positionMint: POSITION, poolId: POOL, usdPerRawUnitA: 1, usdPerRawUnitB: 1, decimalsA: 6, decimalsB: 6 };
  const DAY = 86_400;

  it("time-weights adds: a $100 start with a $9,900 add one day before evaluation reads ~20%, not ~1%", () => {
    const addAt = OPENED + 30 * DAY;
    const evaluatedAt = OPENED + 31 * DAY;
    const fees = ((100 * 30 + 10_000 * 1) * 0.2) / 365; // 20% on time-weighted capital
    const history = [
      { blockTime: OPENED, events: [open("100000000")] },
      { blockTime: addAt, events: [add("9900000000")] },
    ];
    const series = buildRealizedFeeAprSeries({
      ...common, history, evaluatedAt, uncollectedFees: { a: 0n, b: BigInt(Math.round(fees * 1e6)) }, openedAt: OPENED,
    });
    const last = series.points[series.points.length - 1]!;
    expect(last.kind).toBe("evaluation");
    expect(last.aprPct).toBeCloseTo(20, 3);
    // the legacy ratio would have read fees / 10,000 × 365 / 31 × 100 ≈ 1.0%
    expect((fees / 10_000) * (365 / 31) * 100).toBeLessThan(1.1);
  });

  it("the last point equals the summary tile's feeOnlyAprPct (adds, partial withdraw, collected + unclaimed fees)", () => {
    const history = [
      { blockTime: OPENED, events: [open("1000000000")] },
      { blockTime: OPENED + 10 * DAY, events: [add("500000000")] },
      { blockTime: OPENED + 20 * DAY, events: [remove("700000000", "3000000")] },
    ];
    const evaluatedAt = OPENED + 40 * DAY;
    const uncollected = { a: 0n, b: 2_000_000n };
    const series = buildRealizedFeeAprSeries({ ...common, history, evaluatedAt, uncollectedFees: uncollected, openedAt: OPENED });
    const timeline = capitalTimelineFromHistory({ history, positionMint: POSITION, poolId: POOL, openedAt: OPENED, evaluatedAt, liquidityEmpty: false })!;
    const metrics = computePositionPerformance({
      deposited: { a: 0n, b: 1_500_000_000n }, withdrawnPrincipal: { a: 0n, b: 700_000_000n }, feesCollected: { a: 0n, b: 3_000_000n },
      liquidityAmounts: { a: 0n, b: 800_000_000n }, uncollectedFees: uncollected, holdingSeconds: 40 * DAY,
      capitalTimeline: timeline, usdPerRawUnitA: 1, usdPerRawUnitB: 1, decimalsA: 6, decimalsB: 6,
    });
    // capital-days: 1000×10 + 1500×10 + 800×20 = 41,000; fees 5
    expect(metrics.feeOnlyAprPct).toBeCloseTo((5 / 41_000) * 36_500, 9);
    expect(series.points[series.points.length - 1]!.aprPct).toBeCloseTo(metrics.feeOnlyAprPct!, 9);
    // the event-day point at the withdraw: collected fees only, capital-days to day 20 = 1000×10 + 1500×10 = 25,000
    expect(series.points.find((p) => p.date === "2026-10-23")?.aprPct).toBeCloseTo((3 / 25_000) * 36_500, 9);
    expect(series.points.every((p) => p.aprPct === null || Number.isFinite(p.aprPct))).toBe(true);
  });

  it("an emptied position stops accumulating capital-days at its close, not at the evaluation time", () => {
    const history = [
      { blockTime: OPENED, events: [open("100000000")] },
      { blockTime: OPENED + 10 * DAY, events: [remove("100000000", "1000000")] },
    ];
    const evaluatedAt = OPENED + 100 * DAY;
    const closed = buildRealizedFeeAprSeries({ ...common, history, evaluatedAt, uncollectedFees: { a: 0n, b: 0n }, openedAt: OPENED, liquidityEmpty: true });
    // 1 fee over 100 × 10 days of capital → 1/1000 × 36,500 = 36.5%
    expect(closed.points[closed.points.length - 1]!.aprPct).toBeCloseTo(36.5, 9);
  });

  it("returns null rather than NaN when the whole principal was withdrawn at the open time", () => {
    const history = [{ blockTime: OPENED, events: [open("100000000"), remove("100000000", "1000000")] }];
    const series = buildRealizedFeeAprSeries({ ...common, history, evaluatedAt: NOW, uncollectedFees: { a: 0n, b: 0n }, openedAt: OPENED });
    expect(series.points.every((p) => p.aprPct === null)).toBe(true);
  });

  it("describes the time-weighted basis and carries the new label", () => {
    const series = buildRealizedFeeAprSeries({ ...common, history: [], evaluatedAt: NOW, uncollectedFees: { a: 0n, b: 0n }, openedAt: OPENED });
    expect(series.label).toBe("Calculated position APR (cumulative, on-chain events)");
    expect(series.assumptions).toContain("time-weighted average capital");
    expect(series.assumptions).not.toMatch(/÷ deposited/);
  });
});
