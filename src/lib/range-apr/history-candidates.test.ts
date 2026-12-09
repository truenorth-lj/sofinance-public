import { describe, expect, it } from "vitest";
import { CANDIDATE_COVERAGE_FRACTIONS, fitCandidateToMarket, historyCandidates, MAX_EXTENSION_WIDTH_FACTOR } from "./history-candidates";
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

describe("fitCandidateToMarket", () => {
  const candidates = historyCandidates(grid, closes, 1);
  const standard = candidates.find((candidate) => candidate.id === "cover-80")!;

  it("returns a band that already holds the market price unchanged", () => {
    expect(fitCandidateToMarket(standard, grid, closes, 1, 1)).toBe(standard);
  });

  it("stretches the near edge to the market price plus a two-step pad, keeping the other edge", () => {
    const below = fitCandidateToMarket(standard, grid, closes, standard.priceLower - 0.0002, 1)!;
    expect(below.widenedToMarket).toBe(true);
    expect(below.tickUpper).toBe(standard.tickUpper);
    expect(below.tickLower).toBeLessThan(standard.tickLower);
    expect(below.priceLower).toBeLessThan(standard.priceLower - 0.0002);
    const above = fitCandidateToMarket(standard, grid, closes, standard.priceUpper + 0.0002, 1)!;
    expect(above.tickLower).toBe(standard.tickLower);
    expect(above.priceUpper).toBeGreaterThan(standard.priceUpper + 0.0002);
    expect(above.coverage).toBeGreaterThanOrEqual(standard.coverage);
  });

  it("drops a band it would have to stretch past `MAX_EXTENSION_WIDTH_FACTOR` times its own width", () => {
    const width = standard.tickUpper - standard.tickLower;
    const far = standard.priceUpper * (1 + (MAX_EXTENSION_WIDTH_FACTOR + 1) * width * 1e-4);
    expect(fitCandidateToMarket(standard, grid, closes, far, 1)).toBeNull();
  });

  it("clamps a band wider than the venue cap to a window of the cap width that still holds the market price", () => {
    const capped = { ...grid, maxUnits: 6 };
    const wide = candidates[candidates.length - 1]!;
    expect(wide.tickUpper - wide.tickLower).toBeGreaterThan(6);
    const fitted = fitCandidateToMarket(wide, capped, closes, 1.0001, 1)!;
    expect(fitted.tickUpper - fitted.tickLower).toBe(6);
    expect(fitted.priceLower).toBeLessThanOrEqual(1.0001);
    expect(fitted.priceUpper).toBeGreaterThanOrEqual(1.0001);
    expect(fitted.widenedToMarket).toBeUndefined();
    // Market near the cap window's edge: the window slides to keep it, with the pad.
    const slid = fitCandidateToMarket(wide, capped, closes, 1.0003, 1)!;
    expect(slid.tickUpper - slid.tickLower).toBe(6);
    expect(slid.priceUpper).toBeGreaterThanOrEqual(1.0003);
  });
});
