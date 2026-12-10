import { describe, expect, it } from "vitest";
import { DEFAULT_BITGET_QUOTE_TIMEOUT_MS, readSwapQuoteSourceConfig } from "./config";

describe("readSwapQuoteSourceConfig", () => {
  it("defaults to jupiter with no Bitget credentials", () => {
    expect(readSwapQuoteSourceConfig({})).toEqual({ source: "jupiter", invalidSource: null, bitget: null, bitgetTimeoutMs: DEFAULT_BITGET_QUOTE_TIMEOUT_MS });
  });

  it.each([["bitget", "bitget"], [" BEST ", "best"], ["Jupiter", "jupiter"], ["", "jupiter"]] as const)("reads %j as %s", (raw, source) => {
    expect(readSwapQuoteSourceConfig({ SWAP_QUOTE_SOURCE: raw }).source).toBe(source);
  });

  it("falls back to jupiter on an unknown value and reports it", () => {
    expect(readSwapQuoteSourceConfig({ SWAP_QUOTE_SOURCE: "okx" })).toMatchObject({ source: "jupiter", invalidSource: "okx" });
  });

  it("needs both key and secret; the partner code is not required", () => {
    expect(readSwapQuoteSourceConfig({ BGW_API_KEY: "k" }).bitget).toBeNull();
    expect(readSwapQuoteSourceConfig({ BGW_API_SECRET: "s" }).bitget).toBeNull();
    expect(readSwapQuoteSourceConfig({ BGW_API_KEY: " k ", BGW_API_SECRET: "s" }).bitget).toEqual({ apiKey: "k", apiSecret: "s" });
  });

  it("bounds the Bitget timeout", () => {
    expect(readSwapQuoteSourceConfig({ BITGET_QUOTE_TIMEOUT_MS: "800" }).bitgetTimeoutMs).toBe(800);
    expect(readSwapQuoteSourceConfig({ BITGET_QUOTE_TIMEOUT_MS: "999999" }).bitgetTimeoutMs).toBe(10_000);
    expect(readSwapQuoteSourceConfig({ BITGET_QUOTE_TIMEOUT_MS: "-1" }).bitgetTimeoutMs).toBe(DEFAULT_BITGET_QUOTE_TIMEOUT_MS);
    expect(readSwapQuoteSourceConfig({ BITGET_QUOTE_TIMEOUT_MS: "abc" }).bitgetTimeoutMs).toBe(DEFAULT_BITGET_QUOTE_TIMEOUT_MS);
  });
});
