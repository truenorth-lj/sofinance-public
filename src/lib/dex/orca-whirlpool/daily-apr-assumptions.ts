import type { StoredTvlBasis } from "@/lib/stored-tvl-daily-apr";

/**
 * Daily fee APR series for an Orca Whirlpool pool, in the shape of the Raydium, Meteora and Byreal series
 * (`PoolDailyAprResult`), so /api/pool-daily-apr, the pool page and Plan treat every venue alike. The points are built by
 * `buildStoredTvlDailyAprPoints`; this file is only the wording.
 *
 * Volume is GeckoTerminal's daily USD volume. Fees are volume × the pool's trade fee × the share LPs keep (Orca keeps its
 * protocol fee, read from Orca's API). Orca publishes no TVL history, so a day with a stored daily TVL uses it and every
 * other day uses the pool's TVL today.
 */
type OrcaTvlBasis = StoredTvlBasis & { adaptiveFee?: boolean };

export function orcaDailyAprAssumptions(basis: OrcaTvlBasis = { storedDays: 0, days: 0 }): string {
  const tvl = basis.storedDays > 0
    ? `TVL: Orca publishes no TVL history, so SoFinance stores the pool TVL once per UTC day; ${basis.storedDays} of ${basis.days} days use that day's stored TVL. Other days use today's TVL, so their APR is off by however much TVL has changed since.`
    : `TVL: Orca publishes no TVL history${basis.storeProblem ? ` (${basis.storeProblem})` : ""}, so every day here is divided by today's TVL (Orca's figure for the pool). A day's APR is off by however much TVL has changed since.`;
  return [
    "Each point is (that UTC day's USD volume × pool feeRate × LP share ÷ that day's TVL, or today's TVL when none is stored) × 365 × 100.",
    "Volume: GeckoTerminal daily OHLCV (currency=usd). feeRate and LP share: the pool's trade fee and Orca's protocol cut as Orca's API reports them (Orca's own published volume and APR are not used).",
    ...(basis.adaptiveFee ? ["This pool has an adaptive fee: feeRate is its base fee, and the extra fee charged while the price is volatile is not counted, so a day's APR can be a little low."] : []),
    tvl,
    "Ignores concentrated range, IL and rewards. The pool's creation day and the current incomplete UTC day are omitted (partial days would understate APR).",
  ].join(" ");
}
