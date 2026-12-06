import { isIncompleteUtcDay, utcDayStart, type DailyAprPoint } from "./apr-series";
import { buildPoolDailyAprPoints, type GeckoVolumePoint } from "./pool-daily-apr-math";

/**
 * Daily fee APR series for a Byreal CLMM pool, in the shape of the Raydium and Meteora series (`PoolDailyAprResult`), so
 * /api/pool-daily-apr, the pool page and Plan treat every venue alike.
 *
 * Volume is GeckoTerminal's daily USD volume. Fees are volume × the pool's on-chain trade fee × the share LPs keep (the amm
 * config's protocol and fund cuts). Byreal publishes no TVL history, so a day with a stored daily TVL uses it and every other
 * day uses the pool's TVL today; the assumptions say which and how many days were stored.
 */
export type ByrealTvlBasis = { storedDays: number; days: number; storeProblem?: string };

export function byrealDailyAprAssumptions(basis: ByrealTvlBasis = { storedDays: 0, days: 0 }): string {
  const tvl = basis.storedDays > 0
    ? `TVL: Byreal publishes no TVL history, so SoFinance stores the pool TVL once per UTC day; ${basis.storedDays} of ${basis.days} days use that day's stored TVL. Other days use today's TVL, so their APR is off by however much TVL has changed since.`
    : `TVL: Byreal publishes no TVL history${basis.storeProblem ? ` (${basis.storeProblem})` : ""}, so every day here is divided by today's TVL (the pool's vaults at GeckoTerminal token prices). A day's APR is off by however much TVL has changed since.`;
  return [
    "Each point is (that UTC day's USD volume × pool feeRate × LP share ÷ that day's TVL, or today's TVL when none is stored) × 365 × 100.",
    "Volume: GeckoTerminal daily OHLCV (currency=usd). feeRate and LP share: the pool's on-chain trade fee and the amm config's protocol and fund cuts (Byreal's own published volume and APR are not used).",
    tvl,
    "Ignores concentrated range, IL and rewards. The pool's creation day and the current incomplete UTC day are omitted (partial days would understate APR).",
  ].join(" ");
}

/**
 * One point per complete UTC day after the pool's creation day that has GeckoTerminal volume: that day's stored TVL when
 * there is one, else `tvlUsd` (today's). A day GeckoTerminal has no candle for is a gap, never a zero.
 */
export function buildByrealDailyAprPoints(input: {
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
