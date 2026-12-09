import {
  centeredMicro, COVERAGE_FRACTION, snapPriceBand, type SameAssetBand,
} from "./same-asset-presets";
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
