import { describe, it, expect } from "vitest";
import { detectSameAssetPair } from "./same-asset-detection";

describe("detectSameAssetPair", () => {
  const SPCX_POOL = {
    symbolA: "SPCX",
    symbolB: "SPCXx",
    tickCurrent: 54,
    sqrtPriceX64: "18446744073710000000",
    decimalsA: 6,
    decimalsB: 6,
    tickSpacing: 1,
  };

  it("detects SPCX/SPCXx as same-asset pair", () => {
    const context = detectSameAssetPair(SPCX_POOL);
    expect(context).not.toBeNull();
    expect(context?.wrappedSide).toBe("B");
    expect(context?.plainSymbol).toBe("SPCX");
    expect(context?.wrappedSymbol).toBe("SPCXx");
  });

  it("computes fair price of 1 for stock pairs", () => {
    const context = detectSameAssetPair(SPCX_POOL);
    expect(context?.fairPriceBPerA).toBe(1);
  });

  it("computes premium correctly", () => {
    const context = detectSameAssetPair(SPCX_POOL);
    expect(context?.premiumBps).toBeGreaterThan(0);
    expect(context?.premiumBps).toBeLessThan(10);
  });

  it("returns null for non-same-asset pairs", () => {
    const context = detectSameAssetPair({
      symbolA: "SOL",
      symbolB: "USDC",
      tickCurrent: 0,
      sqrtPriceX64: "18446744073709551616",
      decimalsA: 9,
      decimalsB: 6,
      tickSpacing: 1,
    });
    expect(context).toBeNull();
  });

  it("handles suffix-x pattern with multipliers", () => {
    const context = detectSameAssetPair({
      symbolA: "BTC",
      symbolB: "BTCx",
      tickCurrent: -5000,
      sqrtPriceX64: "17446744073709551616",
      decimalsA: 8,
      decimalsB: 8,
      tickSpacing: 1,
      multiplierA: 1,
      multiplierB: 1.002,
    });
    expect(context).not.toBeNull();
    expect(context?.fairPriceBPerA).toBeCloseTo(1 / 1.002, 5);
  });

  it("defaults multipliers to 1 when not provided", () => {
    const context = detectSameAssetPair(SPCX_POOL);
    expect(context?.fairPriceBPerA).toBe(1);
  });
});
