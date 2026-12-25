import { basePoolById, type BaseVenueId } from "@sofinance/engine/protocols/base-cl";
import type { PoolDailyAprResult } from "@/lib/pool-daily-apr";
import { publishedFromDays } from "./apr-refresh";
import { readBasePoolApr } from "./apr-store";
import { feeRateFromPips, readBasePoolFee } from "./fee";

const ASSUMPTIONS = "Each complete UTC day uses that day's volume and the TVL saved for that day. A day without both is a gap. The 24h figure is not copied into the 7d or 30d window. Fees not guaranteed.";

/** Saved daily APR for one Base pool, or null when nothing has been fetched. Does not stamp a catalog snapshot as fresh. */
export async function basePoolDailyApr(venue: BaseVenueId, poolId: string, nowMs = Date.now()): Promise<PoolDailyAprResult | null> {
  const pool = basePoolById(poolId);
  if (!pool || pool.venue !== venue) return null;
  const saved = await readBasePoolApr(pool.poolId);
  if (!saved) return null;
  const published = publishedFromDays(saved.days, nowMs);
  const fee = await readBasePoolFee(pool, nowMs);
  const feePips = fee.feePips ?? saved.feePips ?? pool.listedFeeBps * 100;
  return {
    poolId: pool.poolId,
    label: `${pool.labelA}/${pool.labelB} fee APR`,
    assumptions: fee.delayed
      ? `${ASSUMPTIONS} The pool fee is delayed (${fee.source}).`
      : ASSUMPTIONS,
    feeRate: feeRateFromPips(feePips) * fee.lpFeeFraction,
    published,
    points: saved.days.map((day) => ({
      time: day.time,
      date: new Date(day.time * 1000).toISOString().slice(0, 10),
      aprPct: day.aprPct,
      volumeUsd: day.volumeUsd,
      tvlUsd: day.tvlUsd,
    })),
    sources: ["geckoterminal", "base-pool-apr-daily"],
    fetchedAt: saved.fetchedAt,
  };
}
