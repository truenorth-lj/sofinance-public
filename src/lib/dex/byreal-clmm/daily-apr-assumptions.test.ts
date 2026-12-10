import { describe, expect, it } from "vitest";
import { buildByrealDailyAprPoints, byrealDailyAprAssumptions } from "./daily-apr-assumptions";

const DAY = 86_400;
const D0 = 1_796_342_400; // 2026-12-04T00:00Z
const vol = (i: number, volumeUsd: number) => ({ time: D0 + i * DAY, volumeUsd });

describe("buildByrealDailyAprPoints", () => {
  const base = { feeRate: 0.00005, lpFeeFraction: 0.8, tvlUsd: 36_500, createdAtSeconds: null, nowSeconds: D0 + 5 * DAY + 600 };
  it("is volume x feeRate x LP share / TVL x 365, per complete UTC day", () => {
    const points = buildByrealDailyAprPoints({ ...base, volumes: [vol(0, 1_000_000), vol(1, 2_000_000)] });
    // 1,000,000 x 0.00005 x 0.8 = $40 / $36,500 x 365 = 40 %
    expect(points).toHaveLength(2);
    expect(points[0]).toMatchObject({ date: "2026-12-04", aprPct: expect.closeTo(40, 10), volumeUsd: 1_000_000, tvlUsd: 36_500 });
    expect(points[1]!.aprPct).toBeCloseTo(80, 10);
  });
  it("drops the creation day and the incomplete current day; a missing day is a gap, never a zero", () => {
    const points = buildByrealDailyAprPoints({ ...base, createdAtSeconds: D0 + 3600, nowSeconds: D0 + 3 * DAY + 600, volumes: [vol(0, 5), vol(2, 7), vol(3, 9)] });
    expect(points.map((point) => point.date)).toEqual(["2026-12-06"]);
  });
  it("uses a day's stored TVL where there is one and today's TVL elsewhere", () => {
    const points = buildByrealDailyAprPoints({ ...base, volumes: [vol(0, 1_000_000), vol(1, 1_000_000)], storedTvl: new Map([["2026-12-05", 73_000]]) });
    expect(points.map((point) => point.tvlUsd)).toEqual([36_500, 73_000]);
    expect(points[1]!.aprPct).toBeCloseTo(20, 10);
  });
  it("without TVL or fee there is no APR (volume kept), never a guess", () => {
    const noTvl = buildByrealDailyAprPoints({ ...base, tvlUsd: null, volumes: [vol(0, 100)] });
    expect(noTvl.every((point) => point.aprPct === null && point.volumeUsd === 100)).toBe(true);
    const noFee = buildByrealDailyAprPoints({ ...base, feeRate: null, volumes: [vol(0, 100)] });
    expect(noFee.every((point) => point.aprPct === null)).toBe(true);
  });
});

describe("byrealDailyAprAssumptions", () => {
  it("says every day uses today's TVL when none is stored, and how many are stored when some are", () => {
    expect(byrealDailyAprAssumptions()).toMatch(/every day here is divided by today's TVL/);
    expect(byrealDailyAprAssumptions({ storedDays: 3, days: 10 })).toMatch(/3 of 10 days use that day's stored TVL/);
    expect(byrealDailyAprAssumptions({ storedDays: 0, days: 10, storeProblem: "x" })).toMatch(/\(x\)/);
    expect(byrealDailyAprAssumptions()).not.toMatch(/Raydium|Orca|Meteora/);
  });
});
