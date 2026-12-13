import type { BasePool } from "./catalog";
import { poolFeeApr24hPct } from "./catalog";

export type CatalogDailyPoint = {
  time: number;
  date: string;
  aprPct: number;
  volumeUsd: number;
  tvlUsd: number;
};

const DAY_SECONDS = 86_400;

/**
 * Complete UTC days before `nowMs`, each using the pool's latest 24h volume and TVL.
 * The current incomplete UTC day is left out. This is a fee-rate series from the figures we have,
 * not a stored candle history.
 */
export function catalogDailyApr(pool: Pick<BasePool, "tvlUsd" | "volume24hUsd" | "listedFeeBps">, nowMs: number, days = 7): CatalogDailyPoint[] {
  const aprPct = poolFeeApr24hPct(pool);
  const today = Math.floor(nowMs / 1000 / DAY_SECONDS) * DAY_SECONDS;
  const points: CatalogDailyPoint[] = [];
  for (let ago = days; ago >= 1; ago -= 1) {
    const time = today - ago * DAY_SECONDS;
    points.push({
      time,
      date: new Date(time * 1000).toISOString().slice(0, 10),
      aprPct,
      volumeUsd: pool.volume24hUsd,
      tvlUsd: pool.tvlUsd,
    });
  }
  return points;
}
