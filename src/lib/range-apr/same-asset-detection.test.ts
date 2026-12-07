import BN from "bn.js";
import { describe, expect, it } from "vitest";
import { detectSameAssetPair, sameAssetContextFromRangeApr } from "./same-asset-detection";
import { buildSameAssetContext } from "./same-asset-presets";

/** Production `/api/rwa-pairs` row shape for SPCX/SPCXx (Raydium, Meteora, Orca, Byreal). */
const SPCX_PAIRS = [
  {
    protocol: "raydium-clmm",
    poolAddress: "DUzBLHZ5RZdftPuWVijsvjupndogRM1adGJpsR7YTJro",
    mintA: "SPCXxcqXj6e5dJDVNovHN8744zkbhM2bYudU45BimGb",
    mintB: "Xs3oZwbHvqis4NYcf4YKWmEia2eC84wSiVrcYcTqpH8",
    symbolA: "SPCX",
    symbolB: "SPCXx",
    priceBPerA: 1.0008103505890669,
    feeTierBps: 1,
  },
  {
    protocol: "meteora-dlmm",
    poolAddress: "5pw5tNUaZJpUCnYjZ1V3gd7XkLbrb4zA9pir4LFph2mj",
    mintA: "SPCXxcqXj6e5dJDVNovHN8744zkbhM2bYudU45BimGb",
    mintB: "Xs3oZwbHvqis4NYcf4YKWmEia2eC84wSiVrcYcTqpH8",
    symbolA: "SPCX",
    symbolB: "SPCXx",
    priceBPerA: 1.00081,
    feeTierBps: 1,
  },
  {
    protocol: "orca-whirlpool",
    poolAddress: "F4nKWCptpuhXPhCaFFyWsiqNsUvVd6xVaE4HKpxmUADm",
    mintA: "SPCXxcqXj6e5dJDVNovHN8744zkbhM2bYudU45BimGb",
    mintB: "Xs3oZwbHvqis4NYcf4YKWmEia2eC84wSiVrcYcTqpH8",
    symbolA: "SPCX",
    symbolB: "SPCXx",
    priceBPerA: 1.00081,
    feeTierBps: 4,
  },
  {
    protocol: "byreal-clmm",
    poolAddress: "7u3Sxhz2dpBTk7P9fgsnTeHA1rv2Es5R5rewaW7iNJnN",
    mintA: "SPCXxcqXj6e5dJDVNovHN8744zkbhM2bYudU45BimGb",
    mintB: "Xs3oZwbHvqis4NYcf4YKWmEia2eC84wSiVrcYcTqpH8",
    symbolA: "SPCX",
    symbolB: "SPCXx",
    priceBPerA: 1.00081,
    feeTierBps: 0.5,
  },
] as const;

describe("detectSameAssetPair", () => {
  it.each(SPCX_PAIRS)("detects $protocol SPCX/SPCXx from the production pair shape", (pair) => {
    const result = detectSameAssetPair({
      symbolA: pair.symbolA,
      symbolB: pair.symbolB,
      marketPriceBPerA: pair.priceBPerA,
      tickCurrent: 46_061,
      decimalsA: 6,
      decimalsB: 8,
      tickSpacing: 1,
      multiplierA: 1,
      multiplierB: 1,
    });
    expect(result).not.toBeNull();
    expect(result?.plainSymbol).toBe("SPCX");
    expect(result?.wrappedSymbol).toBe("SPCXx");
    expect(result?.fairPriceBPerA).toBe(1);
    expect(result?.marketPriceBPerA).toBe(pair.priceBPerA);
    expect(result?.premiumBps).toBeCloseTo((pair.priceBPerA - 1) * 10_000, 5);
  });

  it("returns null for pairs that are not a wrap", () => {
    expect(detectSameAssetPair({
      symbolA: "SOL",
      symbolB: "USDC",
      marketPriceBPerA: 150,
      tickCurrent: 0,
      decimalsA: 9,
      decimalsB: 6,
      tickSpacing: 64,
    })).toBeNull();
  });

  it("reads the range-APR UI price and does not throw on the float currentSqrt", () => {
    // Hermetic `pool-range-apr.json`: currentSqrt is a float. `new BN` of that string throws.
    const currentSqrt = 0.10003738550665288;
    expect(() => new BN(String(currentSqrt))).toThrow();
    const result = sameAssetContextFromRangeApr(
      { symbolA: "SPCX", symbolB: "SPCXx", multiplierA: 1, multiplierB: 1 },
      {
        pool: {
          tickCurrent: -46_047,
          currentPrice: 1.0007478499006681,
          decimalsA: 8,
          decimalsB: 6,
          tickSpacing: 10,
        },
      },
    );
    expect(result).not.toBeNull();
    expect(result?.marketPriceBPerA).toBe(1.0007478499006681);
    expect(result?.fairPriceBPerA).toBe(1);
    expect(result?.premiumBps).toBeGreaterThan(5);
    expect(result?.premiumBps).toBeLessThan(50);
  });
});

describe("buildSameAssetContext sqrtPriceX64", () => {
  it("returns null for a float currentSqrt instead of throwing", () => {
    expect(buildSameAssetContext({
      tickCurrent: -46_047,
      sqrtPriceX64: "0.10003738550665288",
      decimalsA: 8,
      decimalsB: 6,
      tickSpacing: 10,
      multiplierA: 1,
      multiplierB: 1,
      wrappedSide: "B",
      plainSymbol: "SPCX",
      wrappedSymbol: "SPCXx",
    })).toBeNull();
  });
});
