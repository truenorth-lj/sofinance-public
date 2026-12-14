import { describe, expect, it } from "vitest";
import { applyPoolBackfill, type ApplyStore } from "./apply";
import type { BaseAprRecord } from "../apr-store";
import type { BaseAprDay } from "../days";

const SOURCE = "backfill:rpc-archive-v1";
const day = (index: number) => Date.parse("2026-01-01T00:00:00Z") / 1000 + index * 86_400;
const poolId = "0xa44d3bb767d953711ea4bce8c0f01f4d7d299af6";

function record(fetchedAt: string, days: BaseAprDay[], tvlUsd = 1_000_000): BaseAprRecord {
  return { poolId, fetchedAt, tvlUsd, volume24hUsd: 10, price0Usd: 1, price1Usd: 1, tick: 0, sqrtPriceX96: "1", days };
}

/** In-memory stand-in for the store with the same conditional-save contract. */
function memoryStore(initial: BaseAprRecord) {
  let row = structuredClone(initial);
  const store: ApplyStore = {
    read: async () => structuredClone(row),
    saveDaysIfUnchanged: async (_id, expected, days) => {
      if (row.fetchedAt !== expected) return false;
      row = { ...row, days: [...days] };
      return true;
    },
  };
  return { store, current: () => row, cronWrite: (next: BaseAprRecord) => { row = structuredClone(next); } };
}

const saved: BaseAprDay[] = [
  { time: day(0), volumeUsd: 1000, tvlUsd: null, aprPct: null },
  { time: day(1), volumeUsd: 1000, tvlUsd: null, aprPct: null },
  { time: day(2), volumeUsd: 500, tvlUsd: 1_000_000, aprPct: 1.8 },
];
const points = [{ time: day(0), tvlUsd: 2_000_000, source: SOURCE }, { time: day(1), tvlUsd: 2_000_000, source: SOURCE }];
const common = { poolId, points, todayStart: day(2), feeRate: 0.0001 };

describe("applyPoolBackfill", () => {
  it("saves the filled days when nothing else writes", async () => {
    const mem = memoryStore(record("T1", saved));
    const result = await applyPoolBackfill({ ...common, write: true, store: mem.store });
    expect(result).toMatchObject({ status: "saved", applied: 2, conflicts: 0, attempts: 1 });
    expect(mem.current().days.filter((d) => d.tvlSource === SOURCE)).toHaveLength(2);
  });

  it("aborts and retries when a cron write lands between the read and the save, and never overwrites it", async () => {
    const mem = memoryStore(record("T1", saved));
    const cronDays: BaseAprDay[] = [
      { time: day(0), volumeUsd: 1000, tvlUsd: null, aprPct: null },
      { time: day(1), volumeUsd: 1000, tvlUsd: null, aprPct: null },
      { time: day(2), volumeUsd: 777, tvlUsd: 3_000_000, aprPct: 0.9 },
    ];
    const cron = { ...record("T2", cronDays, 3_000_000), price0Usd: 42, tick: 99 };
    const result = await applyPoolBackfill({
      ...common, write: true, store: mem.store,
      afterRead: async (attempt) => { if (attempt === 1) mem.cronWrite(cron); },
    });
    expect(result).toMatchObject({ status: "saved", conflicts: 1, attempts: 2 });
    const after = mem.current();
    // The cron's fields survive untouched.
    expect(after).toMatchObject({ fetchedAt: "T2", tvlUsd: 3_000_000, price0Usd: 42, tick: 99 });
    expect(after.days.find((d) => d.time === day(2))).toEqual(cronDays[2]);
    // The retry filled the past days on top of the cron's record.
    expect(after.days.filter((d) => d.tvlSource === SOURCE).map((d) => d.time)).toEqual([day(0), day(1)]);
  });

  it("gives up after the bounded number of attempts and writes nothing", async () => {
    const mem = memoryStore(record("T1", saved));
    let n = 1;
    const result = await applyPoolBackfill({
      ...common, write: true, store: mem.store, maxAttempts: 3,
      afterRead: async () => { n += 1; mem.cronWrite(record(`T${n}`, saved)); },
    });
    expect(result).toMatchObject({ status: "conflict", conflicts: 3, attempts: 3 });
    expect(mem.current().days).toEqual(saved);
  });

  it("does not write in a dry run", async () => {
    const mem = memoryStore(record("T1", saved));
    const result = await applyPoolBackfill({ ...common, write: false, store: mem.store });
    expect(result.status).toBe("dry-run");
    expect(mem.current().days).toEqual(saved);
  });
});
