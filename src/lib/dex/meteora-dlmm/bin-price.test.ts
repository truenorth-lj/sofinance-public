import { describe, expect, it } from "vitest";
import { meteoraDlmmDescriptor } from "./descriptor";
import { meteoraBinIdAtPrice, meteoraBinUiPrice, meteoraSameAssetBins } from "./bin-price";
import { sameAssetRangeFor, type SameAssetPairContext } from "@/lib/range-apr/same-asset-presets";
import { openUnitsForStrategy } from "@/lib/range-apr/same-asset-open-units";

const step = 10;
const decimalsA = 8;
const decimalsB = 6;
const market = 1.00075;
const fair = 1;

describe("meteora same-asset bins", () => {
  it("places micro on the centre bin ± 2, and cover-both around both prices", () => {
    const center = meteoraBinIdAtPrice(market, step, decimalsA, decimalsB);
    expect(meteoraSameAssetBins({
      strategy: "market-centered", width: "micro", marketPrice: market, fairPrice: fair, step, decimalsA, decimalsB,
    })).toEqual({ lower: center - 2, upper: center + 2 });
    const fairBin = meteoraBinIdAtPrice(fair, step, decimalsA, decimalsB);
    expect(meteoraSameAssetBins({
      strategy: "fair-centered", width: "micro", marketPrice: market, fairPrice: fair, step, decimalsA, decimalsB,
    })).toEqual({ lower: fairBin - 2, upper: fairBin + 2 });
    const cover = meteoraSameAssetBins({
      strategy: "cover-both", width: "tight", marketPrice: market, fairPrice: fair, step, decimalsA, decimalsB,
    });
    expect(meteoraBinUiPrice(cover.lower, step, decimalsA, decimalsB)).toBeLessThan(fair);
    expect(meteoraBinUiPrice(cover.upper + 1, step, decimalsA, decimalsB)).toBeGreaterThan(market);
  });

  it("snaps a historical band onto bins and clamps it to 70 around the centre", () => {
    const center = meteoraBinIdAtPrice(1, step, decimalsA, decimalsB);
    const micro = meteoraSameAssetBins({
      strategy: "historical-average", width: "micro", marketPrice: market, fairPrice: fair, step, decimalsA, decimalsB,
      centerPrice: 1, priceLower: 0.99, priceUpper: 1.01,
    });
    expect(micro.lower).toBe(center - 2);
    expect(micro.upper).toBe(center + 2);
    const wide = meteoraSameAssetBins({
      strategy: "historical-average", width: "wide", marketPrice: market, fairPrice: fair, step, decimalsA, decimalsB,
      centerPrice: 1, priceLower: 0.5, priceUpper: 2,
    });
    expect(wide.upper - wide.lower + 1).toBe(70);
    expect(wide.capped).toBe(true);
    expect(micro.capped).toBeUndefined();
    expect(wide.priceLower).toBeLessThan(1);
    expect(wide.priceUpper).toBeGreaterThan(1);
  });

  it("is the descriptor's bin band, and it is not the CLMM tick band", () => {
    const bins = meteoraDlmmDescriptor.meta.priceBandToUnits?.({
      strategy: "cover-both", width: "standard", marketPrice: market, fairPrice: fair, step, decimalsA, decimalsB,
    });
    const context: SameAssetPairContext = {
      marketPriceBPerA: market, fairPriceBPerA: fair, premiumBps: 7.5, tickSpacing: step,
      decimalsA, decimalsB, tickCurrent: 0, sqrtPriceX64: "1", wrappedSide: "B", plainSymbol: "SPCX", wrappedSymbol: "SPCXx",
    };
    const ticks = sameAssetRangeFor(context, "cover-both", "standard");
    expect(bins).toBeTruthy();
    expect(bins!.lower).not.toBe(ticks!.tickLower);
    expect(bins!.upper).toBeGreaterThanOrEqual(bins!.lower);
    expect(openUnitsForStrategy({ rangeUnit: "bin", ticks, bins: bins! }))
      .toEqual({ kind: "units", lower: bins!.lower, upper: bins!.upper });
    expect(openUnitsForStrategy({ rangeUnit: "tick", ticks, bins: bins! }))
      .toEqual({ kind: "units", lower: ticks!.tickLower, upper: ticks!.tickUpper });
    expect(openUnitsForStrategy({ rangeUnit: "bin", ticks, bins: null })).toBeNull();
  });
});
