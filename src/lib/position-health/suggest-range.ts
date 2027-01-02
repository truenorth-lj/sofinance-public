import "@/lib/engine-host";

import { capRangeEstimate } from "@/lib/range-apr/estimate-policy";
import {
  closesInWindow, hasEnoughHistory, medianClose, MIN_HISTORY_HOURS, seriesIsFresh, WINDOW_HOURS, type HourlyClose,
} from "@/lib/range-apr/historical-coverage";
import { fitCandidateToMarket, historyCandidates, type HistoryCandidate } from "@/lib/range-apr/history-candidates";
import { estimateRangeApr } from "@/lib/range-apr/range-apr";
import { toRangeAprInputs } from "@/lib/range-apr/selection";
import {
  computeCenteredRange, defaultSameAssetStrategy, sameAssetRangeFor, type SameAssetPairContext,
} from "@/lib/range-apr/same-asset-presets";
import type { PoolRangeAprPayload } from "@/lib/range-apr/types";
import { aprSnapshotExpired } from "@/lib/rwa-freshness";

/**
 * How a suggested range was chosen.
 * - apr-optimized: centred on the median close of the last 30 days; the width is the candidate with the highest
 *   estimated fee APR (see `scoreCandidates`).
 * - median: centred on the same median, width = the band holding 80% of those closes (no APR estimate available).
 * - market: centred on the current market price, +-30 bps (no price history available). The pre-history behaviour.
 * - market-outside-history: the same market rule, used because history exists but no band from it could hold the
 *   current price (price is outside the last days' range by more than a modest stretch can reach).
 * When a history band had to be stretched to reach the current price, `widenedToMarket` is set.
 */
export type SuggestionBasis = "apr-optimized" | "median" | "market" | "market-outside-history";

export type SuggestedRange = {
  tickLower: number;
  tickUpper: number;
  priceLower: number;
  priceUpper: number;
  /** Share of the closes this range would have covered (0-1), when history is available. */
  historicalCoverage?: number;
  basis: SuggestionBasis;
  /** Days the closes behind a history basis span (newest minus oldest close in the window, 1-30). */
  historyDays?: number;
  /** The history band was stretched to include the current market price. */
  widenedToMarket?: boolean;
  /** Median close the range is centred on (B per A), for a history basis. */
  centerPrice?: number;
  /** Which candidate width won, e.g. "cover-80". */
  candidateId?: string;
  /** Estimator fee APR of the winner, percent. Diagnostic: the portfolio hint does not show a figure. */
  estimatedFeeAprPct?: number;
};

/** What the portfolio loaded for one pool, from caches the page already reads (closes route, saved range-APR payload). */
export type RangeSuggestionData = {
  closes: readonly HourlyClose[] | null;
  payload: PoolRangeAprPayload | null;
  /** Wall-clock seconds when this was loaded: the end of the 30-day window. */
  asOfSeconds: number;
  stale?: boolean;
  degraded?: boolean;
  fetchedAt?: string | null;
};

/** `maxUnits`: the venue's cap on tick spacings (bins) per position (Meteora 70); null or absent when uncapped. */
type SuggestionGrid = { decimalsA: number; decimalsB: number; tickSpacing: number; maxUnits?: number | null };

/** A suggestion must have covered at least this share of the closes, or it is rejected whatever its APR. */
export const MIN_SUGGESTION_COVERAGE = 0.5;
/** The width used when closes exist but no APR estimate does: the Standard (80%) band. */
const MEDIAN_ONLY_CANDIDATE = "cover-80";
const TIE_RELATIVE_EPSILON = 1e-9;
/**
 * GeckoTerminal leaves out hours with no trade, so a quiet pool's newest close can be many hours old and still be
 * its price. The open form's 2-hour freshness would drop those pools; a 30-day median does not need that, so
 * the newest close may be up to a day old. Older than that, the pool is treated as having no usable history.
 */
export const SUGGESTION_MAX_LAG_SECONDS = 24 * 60 * 60;

export type ScoredCandidate = { candidate: HistoryCandidate; feeAprPct: number; score: number };

/** The payload must describe this very grid, or its bins cannot price these ticks. */
function payloadMatches(payload: PoolRangeAprPayload, grid: SuggestionGrid): boolean {
  return payload.pool.tickSpacing === grid.tickSpacing
    && payload.pool.decimalsA === grid.decimalsA
    && payload.pool.decimalsB === grid.decimalsB;
}

/**
 * Score candidates with the range-APR engine the Calculate / Plan tool uses.
 * score = estimated fee APR x share of the 30-day closes inside the band.
 * The estimator re-centres each UTC day on the current price, so it sees time out of range within a day but not
 * drift across days; the coverage factor charges a fixed band for the hours price was outside it.
 * Candidates must hold the market price (so the range is active the moment it is opened) and meet the
 * minimum coverage. Best score wins; a tie (within float noise) goes to the wider range, like Best in the open form.
 */
export function scoreCandidates(
  candidates: readonly HistoryCandidate[],
  payload: PoolRangeAprPayload,
  market: number,
  minCoverage = MIN_SUGGESTION_COVERAGE,
): ScoredCandidate[] {
  const inputs = toRangeAprInputs(payload);
  const scored: ScoredCandidate[] = [];
  for (const candidate of candidates) {
    if (candidate.coverage < minCoverage) continue;
    if (!(candidate.priceLower <= market && market <= candidate.priceUpper)) continue;
    const estimate = capRangeEstimate(payload, estimateRangeApr(inputs, candidate));
    if (estimate.status !== "ok") continue;
    scored.push({ candidate, feeAprPct: estimate.aprPct, score: estimate.aprPct * candidate.coverage });
  }
  return scored;
}

export function pickBestScored(scored: readonly ScoredCandidate[]): ScoredCandidate | null {
  const width = (entry: ScoredCandidate) => entry.candidate.tickUpper - entry.candidate.tickLower;
  let best: ScoredCandidate | null = null;
  for (const entry of scored) {
    if (!best) { best = entry; continue; }
    const tied = Math.abs(entry.score - best.score) <= TIE_RELATIVE_EPSILON * Math.max(1, Math.abs(entry.score), Math.abs(best.score));
    if (tied ? width(entry) > width(best) : entry.score > best.score) best = entry;
  }
  return best;
}

function fromCandidate(
  candidate: HistoryCandidate,
  extra: Pick<SuggestedRange, "basis" | "historyDays" | "centerPrice" | "estimatedFeeAprPct">,
): SuggestedRange {
  return {
    tickLower: candidate.tickLower, tickUpper: candidate.tickUpper,
    priceLower: candidate.priceLower, priceUpper: candidate.priceUpper,
    historicalCoverage: candidate.coverage, candidateId: candidate.id,
    ...(candidate.widenedToMarket ? { widenedToMarket: true } : {}), ...extra,
  };
}

/**
 * The 30-day closes for a suggestion, or null when the series is stale or too short (under 72 closes or under three
 * days between the oldest and newest). GeckoTerminal omits hours with no trade, so `days` is the time the closes span,
 * not their count / 24.
 */
export function suggestionCloses(data: RangeSuggestionData | null | undefined): { closes: number[]; days: number } | null {
  if (!data?.closes?.length || !seriesIsFresh(data.closes, data.asOfSeconds, SUGGESTION_MAX_LAG_SECONDS)) return null;
  const start = data.asOfSeconds - WINDOW_HOURS["30d"] * 3600;
  const inWindow = data.closes.filter((c) => Number.isFinite(c.time) && c.close > 0 && Number.isFinite(c.close)
    && c.time > start && c.time <= data.asOfSeconds);
  const closes = closesInWindow(data.closes, "30d", data.asOfSeconds);
  if (!hasEnoughHistory(closes.length) || !inWindow.length) return null;
  const times = inWindow.map((c) => c.time);
  const spanHours = (Math.max(...times) - Math.min(...times)) / 3600;
  if (spanHours < MIN_HISTORY_HOURS) return null;
  return { closes, days: Math.min(WINDOW_HOURS["30d"] / 24, Math.max(1, Math.round(spanHours / 24))) };
}

/**
 * History path: median centre, width by estimated fee APR. Every band is first fitted to the market price (stretched
 * to include it, within `MAX_EXTENSION_WIDTH_FACTOR`) and the venue's width cap. Null when no fitted band holds the
 * market price with enough coverage.
 */
export function suggestFromHistory(input: {
  market: number;
  grid: SuggestionGrid;
  data: RangeSuggestionData | null | undefined;
  minCoverage?: number;
}): SuggestedRange | null {
  const history = suggestionCloses(input.data);
  if (!history) return null;
  const center = medianClose(history.closes);
  if (center === null) return null;
  const { market, grid, data } = input;
  const minCoverage = input.minCoverage ?? MIN_SUGGESTION_COVERAGE;
  const candidates = historyCandidates(grid, history.closes, center)
    .map((candidate) => fitCandidateToMarket(candidate, grid, history.closes, market, center))
    .filter((candidate): candidate is HistoryCandidate => candidate !== null);
  const base = { historyDays: history.days, centerPrice: center };

  const payload = data?.payload;
  const usable = payload && !payload.sample.degraded && payloadMatches(payload, grid) && !aprSnapshotExpired(payload, data.asOfSeconds * 1_000);
  if (usable) {
    const best = pickBestScored(scoreCandidates(candidates, payload, market, minCoverage));
    if (best) return fromCandidate(best.candidate, { ...base, basis: "apr-optimized", estimatedFeeAprPct: best.feeAprPct });
  }
  const standard = candidates.find((candidate) => candidate.id === MEDIAN_ONLY_CANDIDATE);
  if (standard && standard.coverage >= minCoverage && standard.priceLower <= market && market <= standard.priceUpper) {
    return fromCandidate(standard, { ...base, basis: "median" });
  }
  return null;
}

/** The pre-history suggestion: market-price centred, +-30 bps, on the tick grid (same-asset pairs use the preset rule). */
export function suggestFromMarket(input: {
  market: number;
  grid: SuggestionGrid;
  context: SameAssetPairContext | null;
}): SuggestedRange {
  const { market, grid, context } = input;
  if (context) {
    const band = sameAssetRangeFor(context, defaultSameAssetStrategy(context.premiumBps), "standard");
    if (band) {
      return { tickLower: band.tickLower, tickUpper: band.tickUpper, priceLower: band.priceLower, priceUpper: band.priceUpper, basis: "market" };
    }
  }
  const range = computeCenteredRange(market, 30, grid.decimalsA, grid.decimalsB, grid.tickSpacing);
  return { ...range, basis: "market" };
}

/**
 * Suggested range for an out-of-range position: history first, the market-price rule when history is missing.
 * `grid` is null when the position has no tick grid (no suggestion then, as before).
 */
export function suggestRange(input: {
  market: number;
  grid: SuggestionGrid | null;
  context: SameAssetPairContext | null;
  data?: RangeSuggestionData | null;
  minCoverage?: number;
}): SuggestedRange | undefined {
  const { market, grid, context, data } = input;
  if (!grid) return undefined;
  const fromHistory = suggestFromHistory({ market, grid, data, minCoverage: input.minCoverage });
  if (fromHistory) return fromHistory;
  const fromMarket = suggestFromMarket({ market, grid, context });
  const history = suggestionCloses(data);
  // History exists but no band could hold the current price: say so rather than "history not available".
  return history ? { ...fromMarket, basis: "market-outside-history", historyDays: history.days } : fromMarket;
}
