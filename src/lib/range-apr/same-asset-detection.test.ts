import { describe, it, expect } from "vitest";
import { detectSameAssetPair } from "./same-asset-detection";

describe("detectSameAssetPair", () => {
  it("should detect SPCX/SPCXx Raydium pool as same-asset pair", () => {
    // Real production shape from /api/rwa-pairs for SPCX Raydium pool
    const result = detectSameAssetPair({
      symbolA: "SPCX",
      symbolB: "SPCXx",
      // Example values - these would come from pool state
      tickCurrent: 0,
      sqrtPriceX64: "79228162514264337593543950336", // sqrt(1.0) in X64
      decimalsA: 8,
      decimalsB: 8,
      tickSpacing: 1,
      multiplierA: 1,
      multiplierB: 1,
    });

    expect(result).not.toBeNull();
    expect(result?.plainSymbol).toBe("SPCX");
    expect(result?.wrappedSymbol).toBe("SPCXx");
    expect(result?.fairPriceBPerA).toBe(1); // 1:1 ratio
  });

  it("should detect SPCX/SPCXx Meteora pool as same-asset pair", () => {
    const result = detectSameAssetPair({
      symbolA: "SPCX",
      symbolB: "SPCXx",
      tickCurrent: 0,
      sqrtPriceX64: "79228162514264337593543950336",
      decimalsA: 8,
      decimalsB: 8,
      tickSpacing: 1,
      multiplierA: 1,
      multiplierB: 1,
    });

    expect(result).not.toBeNull();
  });

  it("should return null for non-matching pairs", () => {
    const result = detectSameAssetPair({
      symbolA: "SOL",
      symbolB: "USDC",
      tickCurrent: 0,
      sqrtPriceX64: "79228162514264337593543950336",
      decimalsA: 9,
      decimalsB: 6,
      tickSpacing: 64,
      multiplierA: 1,
      multiplierB: 1,
    });

    expect(result).toBeNull();
  });
});
