import { describe, expect, it } from "vitest";
import { COVERAGE, isCovered, localesFor, prerenderedLocales, type Coverage } from "./coverage";

const SAMPLE: Coverage = { "zh-hans": ["/learn", "/learn/*", "/"] };

describe("coverage", () => {
  it("publishes no zh page yet (A1 ships plumbing only)", () => {
    expect(COVERAGE["zh-hans"]).toEqual([]);
    expect(prerenderedLocales()).toEqual(["en"]);
    for (const path of ["/", "/learn", "/pools", "/app/portfolio", "/terms"]) expect(localesFor(path), path).toEqual(["en"]);
  });

  it("matches exact paths and subtrees", () => {
    expect(isCovered("zh-hans", "/learn", SAMPLE)).toBe(true);
    expect(isCovered("zh-hans", "/learn/what-is-a-same-stock-lp-pool", SAMPLE)).toBe(true);
    expect(isCovered("zh-hans", "/", SAMPLE)).toBe(true);
    expect(isCovered("zh-hans", "/learnx", SAMPLE)).toBe(false);
    expect(isCovered("zh-hans", "/blog", SAMPLE)).toBe(false);
    expect(isCovered("zh-hans", "/blog/x", { "zh-hans": ["/blog/*"] })).toBe(true);
    expect(isCovered("zh-hans", "/blog", { "zh-hans": ["/blog/*"] })).toBe(false);
  });

  it("always covers English and prerenders a locale once it has any page", () => {
    expect(isCovered("en", "/anything", SAMPLE)).toBe(true);
    expect(localesFor("/learn", SAMPLE)).toEqual(["en", "zh-hans"]);
    expect(prerenderedLocales(SAMPLE)).toEqual(["en", "zh-hans"]);
  });
});
