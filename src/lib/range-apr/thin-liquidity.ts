/**
 * Thin-liquidity guard for the range APR model (pure).
 *
 * `estimateRangeApr` gives our liquidity a share `L_me / (L_b + L_me)` of every bin's fees. A bin that holds almost
 * no other liquidity hands us nearly all of its volume, so when price crossed such a bin during the sample window a
 * handful of dollars appears to collect the pool's whole turnover (Orca SOL/JitoSOL: ticks -2753..-2742 hold ~2.5e12
 * against ~3.8e16 in the core, and the Standard preset read ~1,978%). Those bins are not a place anyone could have
 * collected that rate at size: the next dollar of liquidity there would have diluted it away.
 */

/** A bin is thin when its liquidity is below this fraction of the current bin's liquidity. */
export const THIN_BIN_LIQUIDITY_RATIO = 0.01;

/** More than this share of a range's attributed fees from thin bins means the number is not an estimate. */
export const THIN_FEE_SHARE_LIMIT = 0.5;

const LOG_TICK_BASE = Math.log(1.0001);

/** Liquidity of the bin containing the pool price, or null when that bin is outside the supplied window. */
export function currentBinLiquidity(
  bins: readonly { tick: number; liquidity: number }[], tickSpacing: number, currentSqrt: number,
): number | null {
  const first = bins[0];
  if (!first || !(currentSqrt > 0)) return null;
  const tick = Math.floor((2 * Math.log(currentSqrt)) / LOG_TICK_BASE);
  const index = Math.floor(tick / tickSpacing) - first.tick / tickSpacing;
  return bins[index]?.liquidity ?? null;
}

/** Liquidity under which a bin counts as thin; 0 (nothing is thin) when the current bin is empty or unknown. */
export function thinLiquidityBelow(
  bins: readonly { tick: number; liquidity: number }[], tickSpacing: number, currentSqrt: number,
): number {
  const current = currentBinLiquidity(bins, tickSpacing, currentSqrt);
  return current !== null && current > 0 ? current * THIN_BIN_LIQUIDITY_RATIO : 0;
}

/**
 * A thin-bin-driven number that stays within this multiple of the pool's own average LP APR is still plausible and
 * is kept (Orca cbBTC/WBTC 1 bp Wide gets 70% of its fees from a thin tail yet reads 1.6x the pool average); past it
 * the estimate is an artifact of the volume smear and is withheld (SOL/JupSOL Standard 6-9x, SOL/JitoSOL Standard 245-590x).
 */
export const THIN_TOLERATED_AVERAGE_MULTIPLE = 2;

/**
 * Whether the range's estimate is withheld as `thin-liquidity`: most of its fees come from thin bins and the
 * result is out of line with what the pool paid on average. Without a known pool average the first test decides.
 */
export function isThinLiquidityEstimate(
  thin: { thinFees: number; fees: number; aprPct: number }, poolAverageAprPct: number | null,
): boolean {
  if (!(thin.fees > 0) || thin.thinFees / thin.fees <= THIN_FEE_SHARE_LIMIT) return false;
  return poolAverageAprPct === null || thin.aprPct > THIN_TOLERATED_AVERAGE_MULTIPLE * poolAverageAprPct;
}
