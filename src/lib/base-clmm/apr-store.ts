import "server-only";

import { getRwaConfig } from "@/lib/config/rwa-env";
import { getRwaDatabase } from "@/lib/rwa-database";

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

export async function saveBasePoolApr(record: BaseAprRecord): Promise<void> {
  memory.set(record.poolId.toLowerCase(), record);
  const config = safeConfig();
  if (!config?.databaseUrl) return;
  const db = getRwaDatabase();
  await db`
    insert into base_pool_apr_daily (pool_id, payload, fetched_at)
    values (${record.poolId.toLowerCase()}, ${db.json(record as never)}, ${record.fetchedAt})
    on conflict (pool_id) do update set payload = excluded.payload, fetched_at = excluded.fetched_at
  `;
}

export async function readBasePoolApr(poolId: string): Promise<BaseAprRecord | null> {
  const key = poolId.toLowerCase();
  const config = safeConfig();
  if (config?.databaseUrl) {
    try {
      const db = getRwaDatabase();
      const [row] = await db<{ payload: BaseAprRecord }[]>`select payload from base_pool_apr_daily where pool_id = ${key}`;
      if (row?.payload) return row.payload;
    } catch {
      /* the in-memory row is the same process's last successful fetch */
    }
  }
  return memory.get(key) ?? null;
}

function safeConfig(): { databaseUrl?: string } | null {
  try { return getRwaConfig(); }
  catch { return null; }
}
