import "server-only";

import { getRwaConfig } from "@/lib/config/rwa-env";
import { getRwaDatabase } from "@/lib/rwa-database";
import { logBaseAprStoreFailure } from "./apr-log";

import type { BaseAprDay } from "./days";
export type { BaseAprDay } from "./days";

export type BaseAprRecord = {
  poolId: string;
  fetchedAt: string;
  tvlUsd: number;
  volume24hUsd: number;
  price0Usd: number | null;
  price1Usd: number | null;
  tick: number;
  sqrtPriceX96: string;
  days: BaseAprDay[];
  /** Last live `fee()` / v4 `lpFee` observed by the cron, in pips. */
  feePips?: number;
  /** Last Aerodrome `unstakedFee()` observed by the cron, in pips. */
  unstakedFeePips?: number | null;
};

const memory = new Map<string, BaseAprRecord>();

/**
 * PostgreSQL `text`. A truthy oid, so postgres.js will not replace it with the
 * column's jsonb/timestamptz oid during describe. Drizzle's postgres-js driver
 * replaces serializers 3802 and 1184 with `(value) => value` on this shared
 * client (`PostgresRwaStore` constructs drizzle first). `db.json(object)` then
 * reaches `Buffer.byteLength` and throws "Received an instance of Object".
 * A bare JSON string that describe retypes to jsonb is stringified again.
 */
const POSTGRES_TEXT_OID = 25;

export async function saveBasePoolApr(record: BaseAprRecord): Promise<void> {
  const key = record.poolId.toLowerCase();
  const stored = { ...record, poolId: key };
  let config: { databaseUrl?: string };
  try {
    config = getRwaConfig();
  } catch (error) {
    logBaseAprStoreFailure("save", error);
    throw error;
  }
  if (config.databaseUrl) {
    try {
      const db = getRwaDatabase();
      // fetchedAt is an ISO string (`new Date(now).toISOString()` in the market fetch).
      await db`
        insert into base_pool_apr_daily (pool_id, payload, fetched_at)
        values (
          ${key},
          ${db.typed(JSON.stringify(stored), POSTGRES_TEXT_OID)}::jsonb,
          ${db.typed(stored.fetchedAt, POSTGRES_TEXT_OID)}::timestamptz
        )
        on conflict (pool_id) do update set payload = excluded.payload, fetched_at = excluded.fetched_at
      `;
    } catch (error) {
      logBaseAprStoreFailure("save", error);
      throw error;
    }
  }
  memory.set(key, stored);
}

/**
 * Backfill-only write. Replaces the stored `days` and nothing else, and only while the row still carries the
 * `fetched_at` the caller read: `UPDATE … WHERE pool_id AND fetched_at = <read value>`. A cron write in between
 * changes `fetched_at`, so the update matches no row and returns false; the caller re-reads and retries.
 * Returns true when exactly one row was updated.
 */
export async function saveBasePoolAprDaysIfUnchanged(
  poolId: string, expectedFetchedAt: string, days: readonly BaseAprDay[],
): Promise<boolean> {
  const key = poolId.toLowerCase();
  let config: { databaseUrl?: string };
  try {
    config = getRwaConfig();
  } catch (error) {
    logBaseAprStoreFailure("save", error);
    throw error;
  }
  if (config.databaseUrl) {
    try {
      const db = getRwaDatabase();
      const result = await db`
        update base_pool_apr_daily
        set payload = jsonb_set(payload, '{days}', ${db.typed(JSON.stringify(days), POSTGRES_TEXT_OID)}::jsonb)
        where pool_id = ${key}
          and fetched_at = ${db.typed(expectedFetchedAt, POSTGRES_TEXT_OID)}::timestamptz
      `;
      if (result.count === 1) {
        const cached = memory.get(key);
        if (cached) memory.set(key, { ...cached, days: [...days] });
      }
      return result.count === 1;
    } catch (error) {
      logBaseAprStoreFailure("save", error);
      throw error;
    }
  }
  const cached = memory.get(key);
  if (!cached || cached.fetchedAt !== expectedFetchedAt) return false;
  memory.set(key, { ...cached, days: [...days] });
  return true;
}

export async function readBasePoolApr(poolId: string): Promise<BaseAprRecord | null> {
  const key = poolId.toLowerCase();
  const config = safeConfig();
  if (config?.databaseUrl) {
    try {
      const db = getRwaDatabase();
      const [row] = await db<{ payload: BaseAprRecord }[]>`select payload from base_pool_apr_daily where pool_id = ${key}`;
      if (row?.payload) return row.payload;
    } catch (error) {
      // The in-memory row is this process's last successful fetch. The failure itself is logged.
      logBaseAprStoreFailure("read", error);
    }
  }
  return memory.get(key) ?? null;
}

/** One store read for a fee fallback across every Base pool. A failed query still returns this process's memory rows. */
export async function readBasePoolAprs(poolIds: readonly string[]): Promise<Map<string, BaseAprRecord>> {
  const keys = [...new Set(poolIds.map((poolId) => poolId.toLowerCase()))];
  const out = new Map<string, BaseAprRecord>();
  const config = safeConfig();
  if (config?.databaseUrl && keys.length > 0) {
    try {
      const db = getRwaDatabase();
      const rows = await db<{ pool_id: string; payload: BaseAprRecord }[]>`
        select pool_id, payload from base_pool_apr_daily where pool_id in ${db(keys)}
      `;
      for (const row of rows) {
        if (row.payload) out.set(row.pool_id.toLowerCase(), row.payload);
      }
    } catch (error) {
      logBaseAprStoreFailure("read", error);
    }
  }
  for (const key of keys) {
    if (out.has(key)) continue;
    const cached = memory.get(key);
    if (cached) out.set(key, cached);
  }
  return out;
}

function safeConfig(): { databaseUrl?: string } | null {
  try { return getRwaConfig(); }
  catch (error) {
    logBaseAprStoreFailure("read", error);
    return null;
  }
}
