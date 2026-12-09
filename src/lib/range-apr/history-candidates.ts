import {
  centeredMicro, COVERAGE_FRACTION, snapPriceBand, type SameAssetBand,
} from "./same-asset-presets";
import { uiPriceBPerAFromTick } from "@sofinance/engine/position-performance-math";
import { exactTickFromUiPrice, usableTickBounds } from "@sofinance/engine/range-apr/tick-math";
import { coverageShare, narrowestCenteredBand } from "./historical-coverage";

/**
 * Candidate ranges around one centre price, for choosing a width from history (pure).
 * The widths are the ones the open form already offers: Micro (±2 tick steps) and Tight / Standard / Wide
 * (the narrowest bands around the centre holding 50% / 80% / 95% of the closes, `COVERAGE_FRACTION`),
 * plus two steps between them (65% and 90%) so the scoring can land between the presets. Every band is snapped
 * to the pool's tick grid the same way the open form snaps it.
 */
export const CANDIDATE_COVERAGE_FRACTIONS: readonly number[] = [...new Set([...Object.values(COVERAGE_FRACTION), 0.65, 0.9])]
  .sort((left, right) => left - right);

export type HistoryCandidate = SameAssetBand & {
  /** `micro`, or `cover-80` for the band holding 80% of the closes before the snap. */
  id: string;
  /** Share of the closes inside the snapped band. */
  coverage: number;
  /** The band was stretched to include the market price (see `fitCandidateToMarket`). */
  widenedToMarket?: boolean;
};

export function historyCandidates(
  spec: { decimalsA: number; decimalsB: number; tickSpacing: number },
  closes: readonly number[],
  center: number,
): HistoryCandidate[] {
  const { decimalsA, decimalsB, tickSpacing } = spec;
  const micro = centeredMicro(center, decimalsA, decimalsB, tickSpacing);
  const all: HistoryCandidate[] = [
    { ...micro, id: "micro", coverage: coverageShare(closes, micro.priceLower, micro.priceUpper) },
    ...CANDIDATE_COVERAGE_FRACTIONS.map((fraction): HistoryCandidate => {
      const raw = narrowestCenteredBand(closes, center, fraction);
      const snapped = snapPriceBand(raw.priceLower, raw.priceUpper, decimalsA, decimalsB, tickSpacing);
      return { ...snapped, id: `cover-${Math.round(fraction * 100)}`, coverage: coverageShare(closes, snapped.priceLower, snapped.priceUpper) };
    }),
  ];
  // Two widths can snap onto the same ticks on a coarse grid; they then score the same, and a tie keeps the first.
  return all.sort((left, right) => (left.tickUpper - left.tickLower) - (right.tickUpper - right.tickLower));
}

/** A band stretched to reach the market price may be at most this many times as wide as the band the history chose. */
export const MAX_EXTENSION_WIDTH_FACTOR = 3;
/** Pad past the market price when a band is stretched to it, in tick spacings (the open form's cover-both micro pad). */
const MARKET_PAD_STEPS = 2;

export type FitSpec = { decimalsA: number; decimalsB: number; tickSpacing: number; maxUnits?: number | null };

/**
 * Fit one candidate to the market price and the venue's width cap (pure).
 * - Market outside the band: stretch the near edge to the market price plus a pad, keeping the median-side edge. Past
 *   `MAX_EXTENSION_WIDTH_FACTOR` times its own width the band is dropped (null): the history did not choose that range.
 * - Band wider than `maxUnits` tick spacings (Meteora: 70 bins per position): a window of the cap width, centred on the
 *   median and moved just far enough to keep the market price (plus pad) inside.
 * Coverage is measured again on the fitted band. Unchanged candidates are returned as they are.
 */
export function fitCandidateToMarket(
  candidate: HistoryCandidate,
  spec: FitSpec,
  closes: readonly number[],
  market: number,
  center: number,
): HistoryCandidate | null {
  const { decimalsA, decimalsB, tickSpacing } = spec;
  const marketTick = exactTickFromUiPrice(market, decimalsA, decimalsB);
  const pad = MARKET_PAD_STEPS * tickSpacing;
  let lower = candidate.tickLower;
  let upper = candidate.tickUpper;
  const baseWidth = upper - lower;
  let widened = false;
  if (market < candidate.priceLower) {
    lower = Math.floor((marketTick - pad) / tickSpacing) * tickSpacing;
    widened = true;
  } else if (market > candidate.priceUpper) {
    upper = Math.ceil((marketTick + pad) / tickSpacing) * tickSpacing;
    widened = true;
  }
  if (widened && upper - lower > MAX_EXTENSION_WIDTH_FACTOR * baseWidth) return null;
  const maxTicks = spec.maxUnits ? spec.maxUnits * tickSpacing : null;
  let capped = false;
  if (maxTicks !== null && upper - lower > maxTicks) {
    const centerTick = exactTickFromUiPrice(center, decimalsA, decimalsB);
    let start = Math.round((centerTick - maxTicks / 2) / tickSpacing) * tickSpacing;
    if (marketTick - pad < start) start = Math.floor((marketTick - pad) / tickSpacing) * tickSpacing;
    if (marketTick + pad > start + maxTicks) start = Math.ceil((marketTick + pad - maxTicks) / tickSpacing) * tickSpacing;
    lower = start;
    upper = start + maxTicks;
    capped = true;
  }
  if (!widened && !capped) return candidate;
  const bounds = usableTickBounds(tickSpacing);
  lower = Math.max(bounds.min, lower);
  upper = Math.min(bounds.max, upper);
  if (lower >= upper) return null;
  const priceLower = uiPriceBPerAFromTick(lower, decimalsA, decimalsB);
  const priceUpper = uiPriceBPerAFromTick(upper, decimalsA, decimalsB);
  return {
    tickLower: lower, tickUpper: upper, priceLower, priceUpper, id: candidate.id,
    coverage: coverageShare(closes, priceLower, priceUpper), ...(widened ? { widenedToMarket: true } : {}),
  };
}
