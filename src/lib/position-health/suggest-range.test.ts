import { describe, expect, it } from "vitest";
import { medianClose, averageClose } from "@/lib/range-apr/historical-coverage";
import { historyCandidates } from "@/lib/range-apr/history-candidates";
import { payloadFixture, degradedPayloadFixture } from "@/lib/range-apr/payload.fixture";
import {
  MIN_SUGGESTION_COVERAGE, pickBestScored, scoreCandidates, suggestFromHistory, suggestFromMarket, suggestRange,
  SUGGESTION_MAX_LAG_SECONDS, suggestionCloses, type ScoredCandidate,
} from "./suggest-range";
import { closesFixture as closes, GRID, HOUR, NOW, payloadFor as payload, suggestionDataFixture as data } from "./suggestion.fixture";

describe("median centre", () => {
  it("ignores a spike that moves the mean", () => {
    const series = closes(240, { spikes: 3 }).map((candle) => candle.close);
    expect(averageClose(series)).toBeGreaterThan(1.002);
    expect(medianClose(series)).toBeCloseTo(1, 3);
    const suggestion = suggestFromHistory({ market: 1.0001, grid: GRID, data: data({ closes: closes(240, { spikes: 3 }) }) });
    expect(suggestion?.centerPrice).toBeCloseTo(1, 3);
    expect(suggestion!.priceLower).toBeLessThan(1);
    expect(suggestion!.priceUpper).toBeLessThan(1.01);
  });
});

describe("width selection", () => {
  const candidates = historyCandidates(GRID, closes(240).map((candle) => candle.close), 1);

  it("offers micro plus the 50 / 65 / 80 / 90 / 95% coverage bands, narrow to wide", () => {
    const widths = candidates.map((candidate) => candidate.tickUpper - candidate.tickLower);
    expect(widths).toEqual([...widths].sort((a, b) => a - b));
    expect(candidates.map((candidate) => candidate.id)).toEqual(expect.arrayContaining(["cover-50", "cover-80", "cover-95"]));
    for (const candidate of candidates) expect(Math.abs(candidate.tickLower % GRID.tickSpacing)).toBe(0);
  });

  it("scores estimated fee APR x share of closes inside, and keeps only bands that hold the market and 50% of closes", () => {
    const scored = scoreCandidates(candidates, payload("concentrated"), 1.0001);
    expect(scored.length).toBeGreaterThan(1);
    for (const entry of scored) {
      expect(entry.candidate.coverage).toBeGreaterThanOrEqual(MIN_SUGGESTION_COVERAGE);
      expect(entry.candidate.priceLower).toBeLessThanOrEqual(1.0001);
      expect(entry.candidate.priceUpper).toBeGreaterThanOrEqual(1.0001);
      expect(entry.score).toBeCloseTo(entry.feeAprPct * entry.candidate.coverage, 10);
    }
    // A market price outside every band leaves nothing to score.
    expect(scoreCandidates(candidates, payload("concentrated"), 1.5)).toEqual([]);
  });

  it("picks the candidate with the highest score, not the narrowest or the widest", () => {
    const scored = scoreCandidates(candidates, payload("concentrated"), 1.0001);
    const best = pickBestScored(scored)!;
    expect(best.score).toBe(Math.max(...scored.map((entry) => entry.score)));
    const widths = scored.map((entry) => entry.candidate.tickUpper - entry.candidate.tickLower);
    const bestWidth = best.candidate.tickUpper - best.candidate.tickLower;
    expect(bestWidth).toBeGreaterThan(Math.min(...widths));
  });

  it("changes the width with the volume profile: concentrated volume favours a narrower band than spread volume", () => {
    const concentrated = suggestFromHistory({ market: 1.0001, grid: GRID, data: data({ payload: payload("concentrated") }) })!;
    const spread = suggestFromHistory({ market: 1.0001, grid: GRID, data: data({ payload: payload("spread") }) })!;
    expect(concentrated.basis).toBe("apr-optimized");
    expect(spread.basis).toBe("apr-optimized");
    expect(spread.tickUpper - spread.tickLower).toBeGreaterThan(concentrated.tickUpper - concentrated.tickLower);
  });

  it("breaks an exact tie toward the wider range", () => {
    const [narrow, wide] = [candidates[0]!, candidates[candidates.length - 1]!];
    const tied: ScoredCandidate[] = [
      { candidate: narrow, feeAprPct: 10, score: 5 },
      { candidate: wide, feeAprPct: 10, score: 5 + 1e-12 },
    ];
    expect(pickBestScored(tied)?.candidate).toBe(wide);
    expect(pickBestScored([...tied].reverse())?.candidate).toBe(wide);
    expect(pickBestScored([])).toBeNull();
  });

  it("reports the coverage of the winner and the days of history", () => {
    const suggestion = suggestFromHistory({ market: 1.0001, grid: GRID, data: data() })!;
    expect(suggestion.historicalCoverage).toBeGreaterThanOrEqual(MIN_SUGGESTION_COVERAGE);
    expect(suggestion.historyDays).toBe(10);
    expect(suggestion.estimatedFeeAprPct).toBeGreaterThan(0);
    expect(suggestion.tickLower).toBeLessThan(suggestion.tickUpper);
  });
});

describe("market price outside the median bands", () => {
  const closesOnly = closes(240);
  const lowest = Math.min(...closesOnly.map((candle) => candle.close));

  it("stretches the history band to hold the market price instead of dropping the history", () => {
    const market = lowest - 0.0003;
    const suggestion = suggestFromHistory({ market, grid: GRID, data: data({ closes: closesOnly }) })!;
    expect(suggestion).not.toBeNull();
    expect(suggestion.widenedToMarket).toBe(true);
    expect(suggestion.priceLower).toBeLessThanOrEqual(market);
    expect(suggestion.priceUpper).toBeGreaterThanOrEqual(market);
    expect(suggestion.historicalCoverage).toBeGreaterThanOrEqual(MIN_SUGGESTION_COVERAGE);
    expect(suggestion.basis).toBe("apr-optimized");
    expect(suggestRange({ market, grid: GRID, context: null, data: data({ closes: closesOnly }) })?.basis).toBe("apr-optimized");
  });

  it("falls back to the market rule, labelled as outside the history, only when no band can reach the price", () => {
    const suggestion = suggestRange({ market: 1.2, grid: GRID, context: null, data: data() })!;
    expect(suggestion.basis).toBe("market-outside-history");
    expect(suggestion.historyDays).toBe(10);
    expect(suggestion.priceLower).toBeLessThan(1.2);
    expect(suggestion.priceUpper).toBeGreaterThan(1.2);
  });

  it("keeps the plain market label when the history is truly missing", () => {
    expect(suggestRange({ market: 1.2, grid: GRID, context: null, data: data({ closes: closes(48) }) })?.basis).toBe("market");
    expect(suggestRange({ market: 1.2, grid: GRID, context: null, data: null })?.basis).toBe("market");
  });

  it("applies the venue's bin cap to every history candidate", () => {
    const capped = { ...GRID, maxUnits: 8 };
    const suggestion = suggestFromHistory({ market: 1.0001, grid: capped, data: data() })!;
    expect(suggestion.tickUpper - suggestion.tickLower).toBeLessThanOrEqual(8);
    expect(suggestion.priceLower).toBeLessThanOrEqual(1.0001);
    expect(suggestion.priceUpper).toBeGreaterThanOrEqual(1.0001);
  });
});

describe("days of history", () => {
  // Sparse hours (no-trade hours are missing): 100 closes, one every 7 hours.
  const sparse = Array.from({ length: 100 }, (_, index) => ({ time: NOW - (index + 1) * 7 * HOUR, close: 1 + 0.0004 * (((index * 7) % 11) - 5) / 5 }));

  it("is the time the closes span, not their count / 24", () => {
    expect(suggestionCloses(data({ closes: sparse }))?.days).toBe(29);
    expect(suggestionCloses(data({ closes: closes(240) }))?.days).toBe(10);
  });

  it("caps at 30 days and ignores closes outside the 30-day window", () => {
    const old = Array.from({ length: 900 }, (_, index) => ({ time: NOW - (index + 1) * HOUR, close: 1 }));
    expect(suggestionCloses(data({ closes: old }))?.days).toBe(30);
  });

  it("needs three days between the oldest and newest close, not only 72 closes", () => {
    const dense = Array.from({ length: 80 }, (_, index) => ({ time: NOW - (index + 1) * 1800, close: 1 }));
    expect(suggestionCloses(data({ closes: dense }))).toBeNull();
  });
});

describe("fallbacks", () => {
  const market = { market: 1.0001, grid: GRID };

  it("uses the 80% median band when there is history but no usable range-APR payload", () => {
    for (const payloadCase of [null, degradedPayloadFixture(), payload("concentrated", { pool: { ...payloadFixture().pool, tickSpacing: 10 } })]) {
      const suggestion = suggestFromHistory({ ...market, data: data({ payload: payloadCase }) })!;
      expect(suggestion.basis).toBe("median");
      expect(suggestion.candidateId).toBe("cover-80");
      expect(suggestion.estimatedFeeAprPct).toBeUndefined();
    }
  });

  it("ignores an expired saved payload", () => {
    const old = new Date((NOW - 3 * 24 * HOUR) * 1000).toISOString();
    const expired = payload("concentrated", { freshness: { snapshotAt: old, stale: true } });
    expect(suggestFromHistory({ ...market, data: data({ payload: expired }) })?.basis).toBe("median");
  });

  it("returns null without three days of fresh closes, so the market-price rule applies", () => {
    expect(suggestFromHistory({ ...market, data: null })).toBeNull();
    expect(suggestFromHistory({ ...market, data: data({ closes: null }) })).toBeNull();
    expect(suggestFromHistory({ ...market, data: data({ closes: closes(48) }) })).toBeNull();
    const stale = closes(240, { endAgoHours: SUGGESTION_MAX_LAG_SECONDS / HOUR + 1 });
    expect(suggestFromHistory({ ...market, data: data({ closes: stale }) })).toBeNull();
  });

  it("keeps a quiet pool whose newest close is hours old (empty hours are left out of the series)", () => {
    const quiet = closes(240, { endAgoHours: 9 });
    expect(suggestFromHistory({ ...market, data: data({ closes: quiet }) })?.basis).toBe("apr-optimized");
  });

  it("falls back when no history band holds the market price", () => {
    expect(suggestFromHistory({ market: 1.2, grid: GRID, data: data() })).toBeNull();
  });

  it("market rule: +-30 bps around the market price, aligned to the grid, labelled market", () => {
    const suggestion = suggestRange({ ...market, context: null, data: null })!;
    expect(suggestion.basis).toBe("market");
    expect(suggestion.historicalCoverage).toBeUndefined();
    expect(suggestion.priceLower).toBeLessThan(1.0001 * (1 - 0.0029));
    expect(suggestion.priceUpper).toBeGreaterThan(1.0001 * (1 + 0.0029));
    expect(suggestFromMarket({ ...market, context: null })).toEqual(suggestion);
  });

  it("suggests nothing without a tick grid", () => {
    expect(suggestRange({ market: 1, grid: null, context: null, data: data() })).toBeUndefined();
  });

  it("prefers history over the market rule when both exist", () => {
    expect(suggestRange({ ...market, context: null, data: data() })?.basis).toBe("apr-optimized");
  });
});
