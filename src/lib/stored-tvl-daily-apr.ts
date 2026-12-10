import { isIncompleteUtcDay, utcDayStart, type DailyAprPoint } from "./apr-series";
import { buildPoolDailyAprPoints, type GeckoVolumePoint } from "./pool-daily-apr-math";

/** How the daily TVL of a stored-TVL series was found: stored days vs today's TVL, and why the store could not be read. */
export type StoredTvlBasis = { storedDays: number; days: number; storeProblem?: string };

/**
 * Daily fee APR points for a venue whose upstream keeps no TVL history (Byreal, Orca): GeckoTerminal volume x the pool fee
 * x the LP share over TVL. One point per complete UTC day after the pool's creation day that has GeckoTerminal volume:
 * that day's stored TVL when there is one, else `tvlUsd` (today's). A day GeckoTerminal has no candle for is a gap, never
 * a zero.
 */
export function buildStoredTvlDailyAprPoints(input: {
  volumes: readonly GeckoVolumePoint[];
  feeRate: number | null;
  lpFeeFraction: number | null;
  /** Today's TVL, for the days with no stored one. */
  tvlUsd: number | null;
  createdAtSeconds: number | null;
  nowSeconds: number;
  /** UTC day (`YYYY-MM-DD`) → stored TVL in USD. */
  storedTvl?: ReadonlyMap<string, number>;
}): DailyAprPoint[] {
  const firstFullDay = input.createdAtSeconds === null ? null : utcDayStart(input.createdAtSeconds) + 86_400;
  const volumes = input.volumes.filter((row) => !(firstFullDay !== null && row.time < firstFullDay) && !isIncompleteUtcDay(row.time, input.nowSeconds));
  const tvl = volumes.flatMap((row) => {
    const date = new Date(row.time * 1000).toISOString().slice(0, 10);
    const value = input.storedTvl?.get(date) ?? input.tvlUsd;
    return value === null ? [] : [{ time: row.time, tvlUsd: value }];
  });
  return buildPoolDailyAprPoints({
    volumes, tvl, nowSeconds: input.nowSeconds, lpFeeFraction: input.lpFeeFraction,
    snapshot: { feeRate: input.feeRate, tvlUsd: input.tvlUsd, dayVolumeUsd: null, dayVolumeFeeUsd: null, dayFeeApr: null, weekFeeApr: null, monthFeeApr: null },
  });
}
