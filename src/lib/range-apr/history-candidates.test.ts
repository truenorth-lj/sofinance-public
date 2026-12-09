import { describe, expect, it } from "vitest";
import { CANDIDATE_COVERAGE_FRACTIONS, historyCandidates } from "./history-candidates";
import { COVERAGE_FRACTION } from "./same-asset-presets";

const grid = { decimalsA: 6, decimalsB: 6, tickSpacing: 1 };
const closes = Array.from({ length: 200 }, (_, index) => 1 + 0.0004 * (((index * 7) % 11) - 5) / 5);

describe("historyCandidates", () => {
  it("includes the open form's coverage fractions plus two in between", () => {
    expect([...CANDIDATE_COVERAGE_FRACTIONS]).toEqual([0.5, 0.65, 0.8, 0.9, 0.95]);
    for (const fraction of Object.values(COVERAGE_FRACTION)) expect(CANDIDATE_COVERAGE_FRACTIONS).toContain(fraction);
  });

  it("builds tick-aligned bands around the centre, widest holding the most closes", () => {
    const candidates = historyCandidates(grid, closes, 1);
    expect(candidates.map((candidate) => candidate.id)).toContain("micro");
    for (const candidate of candidates) {
      expect(candidate.tickLower).toBeLessThan(candidate.tickUpper);
      expect(candidate.priceLower).toBeLessThan(1);
      expect(candidate.priceUpper).toBeGreaterThan(1);
      expect(candidate.coverage).toBeGreaterThanOrEqual(0);
      expect(candidate.coverage).toBeLessThanOrEqual(1);
    }
    const byId = Object.fromEntries(candidates.map((candidate) => [candidate.id, candidate]));
    expect(byId["cover-95"]!.coverage).toBeGreaterThanOrEqual(byId["cover-80"]!.coverage);
    expect(byId["cover-80"]!.coverage).toBeGreaterThanOrEqual(byId["cover-50"]!.coverage);
  });

  it("moves the whole set with the centre", () => {
    const low = historyCandidates(grid, closes, 1)[0]!;
    const high = historyCandidates(grid, closes.map((close) => close + 0.01), 1.01)[0]!;
    expect(high.tickLower).toBeGreaterThan(low.tickLower);
  });
});
