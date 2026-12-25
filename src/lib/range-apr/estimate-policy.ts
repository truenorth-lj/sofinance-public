import { capAprAtPoolFees } from "@/lib/lp-plan-pool-terms";
import { poolAverageLpAprPct, poolLpFeesPerDay } from "./pool-average-apr";
import type { RangeAprEstimate } from "./range-apr";
import type { PoolRangeAprPayload } from "./types";

/**
 * No range displays more than this multiple of its pool's own average LP APR.
 *
 * Concentration pays more than the average, but the displayed presets sit at 0.7-3.6x it (4 Orca pools and the 21 live
 * Raydium pools with data, 2026-12-07, after the thin-liquidity check), so 25x leaves nearly 7x headroom for a genuinely
 * narrow range on a deep pool. 50x would still let a pool that pays 3% on average show 150%. This is a backstop for
 * artifacts the thin-liquidity check does not catch; it is not a forecast.
 */
export const MAX_POOL_AVERAGE_APR_MULTIPLE = 25;

function averageInputs(payload: PoolRangeAprPayload) {
  return {
    avgDailyVolumeUsd: payload.model?.avgDailyVolumeUsd, feeRate: payload.pool.feeRate,
    lpFeeFraction: payload.pool.lpFeeFraction, poolTvlUsd: payload.pool.tvlUsd,
  };
}

/** The whole pool's observed LP fees, not its average APR or a TVL allocation. */
export function poolLpFeesPerDayUsd(payload: PoolRangeAprPayload): number | null {
  return poolLpFeesPerDay(averageInputs(payload));
}

/** The highest APR a range of this pool may display, or null when the pool average is unknown. */
export function averageMultipleCapPct(payload: PoolRangeAprPayload): number | null {
  const average = poolAverageLpAprPct(averageInputs(payload));
  return average === null ? null : average * MAX_POOL_AVERAGE_APR_MULTIPLE;
}

/**
 * Every displayed estimate is bounded by all fees the pool paid, at the estimate's own capital, and by
 * `MAX_POOL_AVERAGE_APR_MULTIPLE` times the pool's average APR (which needs the real pool TVL).
 *
 * The all-fees bound deliberately passes `poolTvlUsd: 0`: with the real TVL it becomes the pool average itself, which
 * would flatten every concentrated range to the average (see `summarizeApr7d`).
 */
export function capRangeEstimate(payload: PoolRangeAprPayload, estimate: RangeAprEstimate): RangeAprEstimate {
  if (estimate.status !== "ok") return estimate;
  const feeCapped = capAprAtPoolFees(estimate.aprPct, {
    poolLpFeesPerDayUsd: poolLpFeesPerDayUsd(payload), poolTvlUsd: 0, depositUsd: payload.referenceCapitalUsd,
  });
  const multipleCap = averageMultipleCapPct(payload);
  const aprPct = multipleCap === null ? feeCapped : Math.min(feeCapped, multipleCap);
  const hitMultipleCap = multipleCap !== null && estimate.aprPct > multipleCap;
  if (aprPct === estimate.aprPct && !hitMultipleCap) return estimate;
  return {
    ...estimate,
    aprPct,
    feesPerDayUsd: Math.min(estimate.feesPerDayUsd, aprPct / 100 * payload.referenceCapitalUsd / 365),
    ...(hitMultipleCap ? { capped: true } : {}),
  };
}

/** True when a displayed estimate was reduced by the 25× pool-average cap. */
export function isCappedRangeEstimate(estimate: RangeAprEstimate): boolean {
  return estimate.status === "ok" && estimate.capped === true;
}
