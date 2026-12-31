import { describe, expect, it } from "vitest";
import { COVERAGE, indexedLocalesFor, isCovered, isIndexed, localesFor, NOINDEX, prerenderedLocales, type Coverage } from "./coverage";

const SAMPLE: Coverage = { "zh-hans": ["/learn", "/learn/*", "/"] };

describe("coverage", () => {
  it("publishes exactly the B1, B2, B3 and homepage zh pages, and English everywhere", () => {
    expect(COVERAGE["zh-hans"]).toEqual([
      "/",
      "/learn",
      "/learn/what-is-a-same-stock-lp-pool",
      "/learn/how-to-open-an-lp-position",
      "/learn/impermanent-loss-on-same-stock-pools",
      "/blog/lp-position-out-of-range",
      "/blog",
      "/blog/compound-lp-trading-fees-raydium-meteora",
      "/blog/competitor-comparison",
      "/blog/dex-evolution",
      "/blog/how-to-provide-liquidity-raydium-orca-meteora",
      "/blog/robinhood-chain-stock-lp-uniswap-v4",
      "/blog/same-stock-pool-vs-stock-usdc-pool",
      "/blog/xstocks-multiplier-explained",
      "/blog/xstocks-xpoints",
      "/blog/tokenized-stocks-record-27-83b-november-2026",
      "/blog/anthropic-ant-record-close-xstocks-frxusd-same-stock-lp",
      "/blog/solana-tokenized-stocks-235m-holders-raydium-10b",
      "/faq",
      "/mcp",
      "/docs",
      "/docs/fee-apr",
      "/docs/risks",
      "/docs/withdraw",
      "/docs/security",
      "/use-cases/tsla-same-stock-lp",
      "/use-cases/spcx-same-stock-lp",
      "/pools",
      "/pools/*",
    ]);
    expect(prerenderedLocales()).toEqual(["en", "zh-hans"]);
    for (const path of ["/app/portfolio", "/app/rwa-pairs", "/terms", "/fees", "/docs/fees", "/docs/x", "/blog/x", "/learn/x", "/use-cases/x"]) {
      expect(localesFor(path), path).toEqual(["en"]);
    }
    for (const path of ["/", "/learn", "/blog", "/faq", "/mcp", "/docs", "/docs/risks", "/use-cases/tsla-same-stock-lp", "/pools", "/pools/tsla-tslax", "/blog/dex-evolution"]) {
      expect(localesFor(path), path).toEqual(["en", "zh-hans"]);
    }
  });

  it("serves the zh pool pages but indexes only the zh pools list (PM: pool pages noindex in v1)", () => {
    expect(NOINDEX["zh-hans"]).toEqual(["/pools/*"]);
    expect(isIndexed("zh-hans", "/pools/tsla-tslax")).toBe(false);
    expect(isIndexed("zh-hans", "/pools")).toBe(true);
    expect(isIndexed("en", "/pools/tsla-tslax")).toBe(true);
    expect(indexedLocalesFor("/pools/tsla-tslax")).toEqual(["en"]);
    expect(indexedLocalesFor("/pools")).toEqual(["en", "zh-hans"]);
    expect(indexedLocalesFor("/")).toEqual(["en", "zh-hans"]);
    expect(indexedLocalesFor("/learn")).toEqual(["en", "zh-hans"]);
    expect(indexedLocalesFor("/fees")).toEqual(["en"]);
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
