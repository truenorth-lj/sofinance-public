import "server-only";

import { getRwaConfig } from "@/lib/config/rwa-env";
import { getRwaDatabase } from "@/lib/rwa-database";
import { logBaseAprStoreFailure } from "./apr-log";

export type BaseAprDay = { time: number; volumeUsd: number; tvlUsd: number | null; aprPct: number | null };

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

function safeConfig(): { databaseUrl?: string } | null {
  try { return getRwaConfig(); }
  catch (error) {
    logBaseAprStoreFailure("read", error);
    return null;
  }
}
