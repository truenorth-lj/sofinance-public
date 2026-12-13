import { basePoolById, catalogDailyApr, poolFeeApr24hPct, type BaseVenueId } from "@sofinance/engine/protocols/base-cl";
import type { PoolDailyAprResult } from "@/lib/pool-daily-apr";

const ASSUMPTIONS = "Each complete UTC day uses this pool's latest 24h volume, listed fee and TVL. The current incomplete UTC day is left out. Fees not guaranteed.";

/** Seven complete UTC days from the catalog figures, or null when this venue does not list the pool. */
export function basePoolDailyApr(venue: BaseVenueId, poolId: string, nowMs = Date.now()): PoolDailyAprResult | null {
  const pool = basePoolById(poolId);
  if (!pool || pool.venue !== venue) return null;
  const apr = poolFeeApr24hPct(pool);
  return {
    poolId: pool.poolId,
    label: `${pool.labelA}/${pool.labelB} fee APR`,
    assumptions: ASSUMPTIONS,
    feeRate: pool.listedFeeBps / 10_000,
    published: { dayFeeApr: apr, weekFeeApr: apr, monthFeeApr: apr },
    points: catalogDailyApr(pool, nowMs),
    sources: ["catalog"],
    fetchedAt: new Date(nowMs).toISOString(),
  };
}
