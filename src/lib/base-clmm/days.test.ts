import { describe, expect, it } from "vitest";
import { applyBackfill, feeApr, isBackfilledDay, mergeCronDays, TVL_BACKFILL_PREFIX, type BaseAprDay } from "./days";

const SOURCE = `${TVL_BACKFILL_PREFIX}rpc-archive-v1`;
const day = (index: number) => Date.parse("2026-01-01T00:00:00Z") / 1000 + index * 86_400;
const FEE = 0.0001;

describe("mergeCronDays precedence", () => {
  it("replaces a backfilled TVL when the cron writes that day, and drops the tag", () => {
    const saved: BaseAprDay[] = [{ time: day(2), volumeUsd: 10, tvlUsd: 123, aprPct: 0.1, tvlSource: SOURCE }];
    const merged = mergeCronDays({ saved, volumes: [{ time: day(2), volumeUsd: 1000 }], todayStart: day(2), liveTvlUsd: 1_000_000, feeRate: FEE });
    expect(merged).toEqual([{ time: day(2), volumeUsd: 1000, tvlUsd: 1_000_000, aprPct: feeApr(1000, 1_000_000, FEE) }]);
    expect(merged[0]).not.toHaveProperty("tvlSource");
  });

  it("keeps a backfilled TVL on past days, and its tag, when the cron refreshes the volume", () => {
    const saved: BaseAprDay[] = [{ time: day(0), volumeUsd: 10, tvlUsd: 500_000, aprPct: 0.7, tvlSource: SOURCE }];
    const merged = mergeCronDays({
      saved, volumes: [{ time: day(0), volumeUsd: 2000 }, { time: day(1), volumeUsd: 3000 }], todayStart: day(1), liveTvlUsd: 900_000, feeRate: FEE,
    });
    expect(merged[0]).toEqual({ time: day(0), volumeUsd: 2000, tvlUsd: 500_000, aprPct: feeApr(2000, 500_000, FEE), tvlSource: SOURCE });
    expect(merged[1]).toEqual({ time: day(1), volumeUsd: 3000, tvlUsd: 900_000, aprPct: feeApr(3000, 900_000, FEE) });
  });

  it("keeps a TVL the cron already wrote and never gives past days today's TVL", () => {
    const saved: BaseAprDay[] = [{ time: day(0), volumeUsd: 10, tvlUsd: 400_000, aprPct: 1 }];
    const merged = mergeCronDays({
      saved, volumes: [{ time: day(0), volumeUsd: 20 }, { time: day(-1), volumeUsd: 30 }], todayStart: day(1), liveTvlUsd: 900_000, feeRate: FEE,
    });
    expect(merged.find((entry) => entry.time === day(0))?.tvlUsd).toBe(400_000);
    expect(merged.find((entry) => entry.time === day(-1))).toMatchObject({ tvlUsd: null, aprPct: null });
  });

  it("keeps an older day's recorded feePips instead of rewriting its APR with today's fee", () => {
    const saved: BaseAprDay[] = [{ time: day(0), volumeUsd: 1000, tvlUsd: 1_000_000, aprPct: feeApr(1000, 1_000_000, 0.000032), feePips: 32 }];
    const merged = mergeCronDays({
      saved, volumes: [{ time: day(0), volumeUsd: 1000 }, { time: day(1), volumeUsd: 2000 }],
      todayStart: day(1), liveTvlUsd: 1_000_000, feeRate: 0.00041, feePips: 410,
    });
    expect(merged[0]).toMatchObject({ feePips: 32, aprPct: feeApr(1000, 1_000_000, 0.000032) });
    expect(merged[1]).toMatchObject({ feePips: 410, aprPct: feeApr(2000, 1_000_000, 0.00041) });
  });
});

describe("applyBackfill", () => {
  const saved: BaseAprDay[] = [
    { time: day(0), volumeUsd: 1000, tvlUsd: null, aprPct: null },
    { time: day(1), volumeUsd: 1000, tvlUsd: 777, aprPct: 5 },
    { time: day(2), volumeUsd: 1000, tvlUsd: 1, aprPct: 1, tvlSource: SOURCE },
    { time: day(3), volumeUsd: 1000, tvlUsd: null, aprPct: null },
  ];

  it("fills empty past days, refreshes its own days, leaves cron days, today and unknown days alone", () => {
    const result = applyBackfill({
      saved, todayStart: day(3), feeRate: FEE,
      points: [
        { time: day(0), tvlUsd: 2_000_000, source: SOURCE }, { time: day(1), tvlUsd: 2_000_000, source: SOURCE },
        { time: day(2), tvlUsd: 3_000_000, source: SOURCE }, { time: day(3), tvlUsd: 2_000_000, source: SOURCE },
        { time: day(9), tvlUsd: 2_000_000, source: SOURCE },
      ],
    });
    expect(result.applied).toBe(2);
    expect(result.days[0]).toEqual({ time: day(0), volumeUsd: 1000, tvlUsd: 2_000_000, aprPct: feeApr(1000, 2_000_000, FEE), tvlSource: SOURCE });
    expect(result.days[1]).toEqual(saved[1]);
    expect(result.days[2]).toMatchObject({ tvlUsd: 3_000_000, tvlSource: SOURCE });
    expect(result.days[3]).toEqual(saved[3]);
    expect(result.skipped.map((entry) => entry.reason).sort()).toEqual(["cron TVL kept", "incomplete day", "no volume row"]);
  });

  it("rejects an untagged or non-positive point and never mutates its input", () => {
    const before = structuredClone(saved);
    const result = applyBackfill({
      saved, todayStart: day(9), feeRate: FEE,
      points: [{ time: day(0), tvlUsd: 5, source: "geckoterminal" }, { time: day(3), tvlUsd: 0, source: SOURCE }],
    });
    expect(result.applied).toBe(0);
    expect(result.days[0]!.tvlUsd).toBeNull();
    expect(saved).toEqual(before);
  });

  it("recognises only backfill tags", () => {
    expect(isBackfilledDay({ tvlSource: SOURCE })).toBe(true);
    expect(isBackfilledDay({ tvlSource: "market" })).toBe(false);
    expect(isBackfilledDay({})).toBe(false);
  });
});
