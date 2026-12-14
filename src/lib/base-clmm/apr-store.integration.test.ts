/** Real Postgres: save, then read, then readBasePoolApr. No mocked database. */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { drizzle } from "drizzle-orm/postgres-js";
import { getRwaDatabase } from "@/lib/rwa-database";
import { readBasePoolApr, saveBasePoolApr, type BaseAprRecord } from "./apr-store";

const url = process.env.RWA_DB_TEST_URL;
const poolId = "0xa1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1";

describe.skipIf(!url)("base pool APR store round-trips through Postgres", () => {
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
    await db`delete from base_pool_apr_daily where pool_id = ${poolId}`;
    // The APR cron constructs PostgresRwaStore, which calls drizzle() on this same client, before any save.
    drizzle(db);
  });

  afterAll(async () => {
    if (!url) return;
    const db = getRwaDatabase();
    await db`delete from base_pool_apr_daily where pool_id = ${poolId}`;
    await db.end({ timeout: 2 });
  });

  it("saves, reads the Postgres row, and readBasePoolApr returns that row, including a second write", async () => {
    const db = getRwaDatabase();
    const serializers = db.options.serializers as Record<number, (value: unknown) => unknown>;
    expect(serializers[3802]?.({ ok: true })).toEqual({ ok: true });

    const first = record("2026-12-14T00:15:00.000Z", 1.5);
    await saveBasePoolApr(first);
    const [inserted] = await db<{ kind: string; fetched: string }[]>`
      select jsonb_typeof(payload) as kind,
        to_char(fetched_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as fetched
      from base_pool_apr_daily where pool_id = ${poolId}
    `;
    expect(inserted).toEqual({ kind: "object", fetched: first.fetchedAt });

    await db`
      update base_pool_apr_daily
      set payload = jsonb_set(payload, '{fetchedAt}', '"from-sql"'::jsonb)
      where pool_id = ${poolId}
    `;
    const fromDatabase = await readBasePoolApr(poolId);
    expect(fromDatabase).toMatchObject({ poolId, fetchedAt: "from-sql", tvlUsd: first.tvlUsd, days: first.days });

    const second = record("2026-12-14T04:15:00.000Z", 9);
    await saveBasePoolApr(second);
    const [row] = await db<{ count: number; kind: string }[]>`
      select count(*)::int as count, jsonb_typeof((select payload from base_pool_apr_daily where pool_id = ${poolId})) as kind
      from base_pool_apr_daily where pool_id = ${poolId}
    `;
    expect(row).toEqual({ count: 1, kind: "object" });
    expect(await readBasePoolApr(poolId)).toEqual(second);
  }, 30_000);
});

function record(fetchedAt: string, tvlUsd: number): BaseAprRecord {
  return {
    poolId,
    fetchedAt,
    tvlUsd,
    volume24hUsd: 2,
    price0Usd: null,
    price1Usd: 3,
    tick: -4,
    sqrtPriceX96: "123",
    days: [{ time: 1_700_000_000, volumeUsd: 4, tvlUsd: null, aprPct: 1.25 }],
  };
}
