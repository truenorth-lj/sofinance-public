/** Real Postgres: the backfill's conditional save must not overwrite a concurrent cron write. No mocked database. */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { drizzle } from "drizzle-orm/postgres-js";
import { getRwaDatabase } from "@/lib/rwa-database";
import { readBasePoolApr, saveBasePoolApr, saveBasePoolAprDaysIfUnchanged, type BaseAprRecord } from "./apr-store";
import { applyPoolBackfill } from "./tvl-history/apply";
import type { BaseAprDay } from "./days";

const url = process.env.RWA_DB_TEST_URL;
const poolId = "0xb2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2";
const SOURCE = "backfill:rpc-archive-v1";
const day = (index: number) => Date.parse("2026-01-01T00:00:00Z") / 1000 + index * 86_400;

const pastDays: BaseAprDay[] = [
  { time: day(0), volumeUsd: 1000, tvlUsd: null, aprPct: null },
  { time: day(1), volumeUsd: 1000, tvlUsd: null, aprPct: null },
];
const points = [{ time: day(0), tvlUsd: 2_000_000, source: SOURCE }, { time: day(1), tvlUsd: 2_000_000, source: SOURCE }];

function record(fetchedAt: string, today: BaseAprDay, tvlUsd: number): BaseAprRecord {
  return {
    poolId, fetchedAt, tvlUsd, volume24hUsd: 10, price0Usd: 1, price1Usd: 1, tick: 0, sqrtPriceX96: "1",
    days: [...pastDays.map((d) => ({ ...d })), today],
  };
}

describe.skipIf(!url)("backfill apply against Postgres", () => {
  beforeAll(async () => {
    vi.stubEnv("SOFINANCE_RWA_DATABASE_URL", url!);
    vi.stubEnv("SOFINANCE_RWA_STORE_MODE", "gateway");
    vi.stubEnv("VERCEL", "");
    vi.stubEnv("SOFINANCE_RWA_DB_PRIVATE_HOST", "");
    vi.stubEnv("SOFINANCE_RWA_DB_CA_PEM", "");
    const db = getRwaDatabase();
    await db`
      CREATE TABLE IF NOT EXISTS base_pool_apr_daily (
        pool_id text PRIMARY KEY,
        payload jsonb NOT NULL,
        fetched_at timestamp with time zone NOT NULL,
        CONSTRAINT base_pool_apr_daily_pool_id_check CHECK (pool_id ~ '^0x[0-9a-f]{40}$' OR pool_id ~ '^0x[0-9a-f]{64}$')
      )
    `;
    drizzle(db);
  });

  afterAll(async () => {
    if (!url) return;
    const db = getRwaDatabase();
    await db`delete from base_pool_apr_daily where pool_id = ${poolId}`;
    await db.end({ timeout: 2 });
  });

  const store = { read: readBasePoolApr, saveDaysIfUnchanged: saveBasePoolAprDaysIfUnchanged };
  const common = { poolId, points, todayStart: day(2), feeRate: 0.0001, write: true, store };

  it("saves when the row is unchanged, keeping fetched_at and the other payload fields", async () => {
    const db = getRwaDatabase();
    await db`delete from base_pool_apr_daily where pool_id = ${poolId}`;
    const initial = record("2026-01-03T00:15:00.000Z", { time: day(2), volumeUsd: 500, tvlUsd: 1_000_000, aprPct: 1.8 }, 1_000_000);
    await saveBasePoolApr(initial);
    const result = await applyPoolBackfill(common);
    expect(result).toMatchObject({ status: "saved", applied: 2, conflicts: 0 });
    const after = await readBasePoolApr(poolId);
    expect(after).toMatchObject({ fetchedAt: initial.fetchedAt, tvlUsd: 1_000_000 });
    expect(after?.days.filter((d) => d.tvlSource === SOURCE)).toHaveLength(2);
    const [row] = await db<{ fetched: string }[]>`
      select to_char(fetched_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as fetched
      from base_pool_apr_daily where pool_id = ${poolId}`;
    expect(row?.fetched).toBe(initial.fetchedAt);
  }, 30_000);

  it("aborts and retries when a cron write lands between the read and the save, and never overwrites it", async () => {
    const db = getRwaDatabase();
    await db`delete from base_pool_apr_daily where pool_id = ${poolId}`;
    await saveBasePoolApr(record("2026-01-03T00:15:00.000Z", { time: day(2), volumeUsd: 500, tvlUsd: 1_000_000, aprPct: 1.8 }, 1_000_000));
    const cronToday: BaseAprDay = { time: day(2), volumeUsd: 777, tvlUsd: 3_000_000, aprPct: 0.9 };
    const cron = { ...record("2026-01-03T04:15:00.000Z", cronToday, 3_000_000), price0Usd: 42, tick: 99 };
    const result = await applyPoolBackfill({
      ...common,
      // The cron saves its whole record after apply read the old one.
      afterRead: async (attempt) => { if (attempt === 1) await saveBasePoolApr(cron); },
    });
    expect(result).toMatchObject({ status: "saved", conflicts: 1, attempts: 2 });
    const after = await readBasePoolApr(poolId);
    expect(after).toMatchObject({ fetchedAt: cron.fetchedAt, tvlUsd: 3_000_000, price0Usd: 42, tick: 99 });
    expect(after?.days.find((d) => d.time === day(2))).toEqual(cronToday);
    expect(after?.days.filter((d) => d.tvlSource === SOURCE)).toHaveLength(2);
  }, 30_000);

  it("reports false for a stale fetched_at and writes nothing", async () => {
    const db = getRwaDatabase();
    const before = await readBasePoolApr(poolId);
    expect(await saveBasePoolAprDaysIfUnchanged(poolId, "2020-01-01T00:00:00.000Z", [])).toBe(false);
    expect(await readBasePoolApr(poolId)).toEqual(before);
    void db;
  }, 30_000);
});
