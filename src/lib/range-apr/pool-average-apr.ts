/** What a pool's LPs collected on average, the yardstick every range estimate is held against (pure). */

type AverageAprInputs = {
  avgDailyVolumeUsd: number;
  /** Trade fee as a fraction (0.0005 = 5 bps). */
  feeRate: number;
  /** Share of the trade fee LPs keep. */
  lpFeeFraction: number;
};

const DAYS_PER_YEAR = 365;
const isNonNegative = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0;

/** Fees the whole pool paid its LPs per day (sample-window average), or null when an input is missing. */
export function poolLpFeesPerDay(inputs: Partial<AverageAprInputs>): number | null {
  const { avgDailyVolumeUsd: volume, feeRate: fee, lpFeeFraction: share } = inputs;
  return isNonNegative(volume) && isNonNegative(fee) && isNonNegative(share) ? volume * fee * share : null;
}

/**
 * The pool's own average LP fee APR in percent (all its fees over all its TVL), or null without a positive TVL.
 * A concentrated range collects above this by design, but not by orders of magnitude.
 */
export function poolAverageLpAprPct(inputs: Partial<AverageAprInputs> & { poolTvlUsd?: number | null }): number | null {
  const fees = poolLpFeesPerDay(inputs);
  const tvl = inputs.poolTvlUsd;
  return fees !== null && typeof tvl === "number" && Number.isFinite(tvl) && tvl > 0 ? (fees * DAYS_PER_YEAR / tvl) * 100 : null;
}
