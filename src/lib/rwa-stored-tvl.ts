import "server-only";
import { getRwaConfig } from "@/lib/config/rwa-env";
import { getRwaStore } from "@/lib/rwa-store";

/**
 * A pool's stored daily TVL as UTC day → USD, from the APR refresh's saved daily rows (`rwa_apr_daily.tvl_usd`, the pool's
 * TVL when the day's first successful refresh ran). Byreal and Orca publish no TVL history, so this is the only per-day TVL
 * there is, and it starts the day the pool joined the cron feed.
 *
 * A row counts only when it is a finished `ok` row captured on the UTC day it is dated: the history dates its rows in
 * Taipei, and only a refresh from 08:00 Taipei (00:00 UTC) on counts for a Taipei day, so those are the same calendar
 * day. Anything else (pending, failed, no TVL, or a gateway on an older build that omits `tvlUsd`) is left out and that
 * day uses today's TVL. Without the store (`SOFINANCE_RWA_DB_ENABLED` off) there is none; a store error throws, and the
 * series then says why.
 */
export async function storedPoolTvl(poolId: string, from: string, to: string): Promise<ReadonlyMap<string, number>> {
  if (!getRwaConfig().enabled) return new Map();
  const { points } = await getRwaStore().request({ op: "history", poolId, from, to });
  return new Map(points.flatMap((point) => {
    const capturedOn = point.capturedAt?.slice(0, 10);
    const tvl = point.tvlUsd;
    return point.status === "ok" && capturedOn === point.date && typeof tvl === "number" && Number.isFinite(tvl) && tvl > 0 ? [[point.date, tvl] as const] : [];
  }));
}
