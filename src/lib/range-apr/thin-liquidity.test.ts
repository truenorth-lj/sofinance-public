import { describe, expect, it } from "vitest";
import { estimateRangeApr, type AprBin, type RangeAprInputs } from "./range-apr";
import {
  currentBinLiquidity, isThinLiquidityEstimate, THIN_FEE_SHARE_LIMIT, THIN_TOLERATED_AVERAGE_MULTIPLE, thinLiquidityBelow,
} from "./thin-liquidity";

/** Ticks -10..9, deep liquidity (1e12) in the core -3..2 and 1e9 (0.1% of it) elsewhere; price sits in tick 0. */
function bins(volumeByTick: Record<number, number>): AprBin[] {
  return Array.from({ length: 20 }, (_, index) => {
    const tick = index - 10;
    return { tick, liquidity: tick >= -3 && tick <= 2 ? 1e12 : 1e9, volumeUsd: volumeByTick[tick] ?? 0 };
  });
}

function inputs(volumeByTick: Record<number, number>, patch: Partial<RangeAprInputs> = {}): RangeAprInputs {
  const total = Object.values(volumeByTick).reduce((sum, value) => sum + value, 0);
  return {
    tickSpacing: 1, bins: bins(volumeByTick), currentSqrt: 1, usdPerRawB: 1, feeRate: 0.0001, lpFeeFraction: 0.87,
    avgDailyVolumeUsd: total, capitalUsd: 100, ...patch,
  };
}
const range = { tickLower: -8, tickUpper: 8 };

describe("currentBinLiquidity / thinLiquidityBelow", () => {
  it("reads the bin that holds the pool price, for any tick spacing", () => {
    expect(currentBinLiquidity(bins({}), 1, 1)).toBe(1e12);
    expect(currentBinLiquidity(bins({}), 1, Math.sqrt(1.0001 ** -5))).toBe(1e9); // tick -5 is thin
    const spaced = [{ tick: -8, liquidity: 5 }, { tick: 0, liquidity: 7 }, { tick: 8, liquidity: 9 }];
    expect(currentBinLiquidity(spaced, 8, Math.sqrt(1.0001 ** 3))).toBe(7);
    expect(currentBinLiquidity(spaced, 8, Math.sqrt(1.0001 ** -3))).toBe(5);
  });

  it("is null outside the window and thins nothing without a current bin to compare against", () => {
    expect(currentBinLiquidity(bins({}), 1, Math.sqrt(1.0001 ** 500))).toBeNull();
    expect(currentBinLiquidity([], 1, 1)).toBeNull();
    expect(thinLiquidityBelow(bins({}), 1, Math.sqrt(1.0001 ** 500))).toBe(0);
    expect(thinLiquidityBelow([{ tick: 0, liquidity: 0 }], 1, 1)).toBe(0);
  });

  it("puts the line at 1% of the current bin", () => {
    expect(thinLiquidityBelow(bins({}), 1, 1)).toBeCloseTo(1e10, 0);
  });
});

describe("isThinLiquidityEstimate", () => {
  it("needs more than the share limit of fees from thin bins", () => {
    expect(isThinLiquidityEstimate({ thinFees: THIN_FEE_SHARE_LIMIT, fees: 1, aprPct: 1e6 }, 1)).toBe(false);
    expect(isThinLiquidityEstimate({ thinFees: 0.51, fees: 1, aprPct: 1e6 }, 1)).toBe(true);
    expect(isThinLiquidityEstimate({ thinFees: 0, fees: 0, aprPct: 0 }, 1)).toBe(false);
  });

  it("keeps a thin-driven number that stays within the tolerated multiple of the pool average", () => {
    const thin = (aprPct: number) => ({ thinFees: 0.7, fees: 1, aprPct });
    expect(isThinLiquidityEstimate(thin(THIN_TOLERATED_AVERAGE_MULTIPLE * 30), 30)).toBe(false);
    expect(isThinLiquidityEstimate(thin(THIN_TOLERATED_AVERAGE_MULTIPLE * 30 + 1), 30)).toBe(true);
    expect(isThinLiquidityEstimate(thin(1), null)).toBe(true);
  });
});

describe("estimateRangeApr with thin bins", () => {
  // Average pool LP APR here: 1000/d * 0.0001 * 0.87 * 365 / 1e8 TVL = 0.00003%, far below any range number.
  const poolTvlUsd = 1e8;

  it("withholds a range whose fees come mostly from thin bins and far above the pool average", () => {
    const thinTraffic = inputs({ 0: 100, 6: 900 }, { poolTvlUsd });
    expect(estimateRangeApr(thinTraffic, range)).toEqual({ status: "unavailable", reason: "thin-liquidity" });
  });

  it("keeps the same range when the traffic sits in the core", () => {
    const coreTraffic = inputs({ 0: 1000 }, { poolTvlUsd });
    expect(estimateRangeApr(coreTraffic, range).status).toBe("ok");
  });

  it("counts a bin with no liquidity as thin", () => {
    const empty = inputs({ 0: 100, 6: 900 }, { poolTvlUsd, bins: bins({ 0: 100, 6: 900 }).map((bin) => (bin.tick === 6 ? { ...bin, liquidity: 0 } : bin)) });
    expect(estimateRangeApr(empty, range)).toEqual({ status: "unavailable", reason: "thin-liquidity" });
  });

  it("estimates normally when the range never reaches a thin bin", () => {
    expect(estimateRangeApr(inputs({ 0: 100, 6: 900 }, { poolTvlUsd }), { tickLower: -3, tickUpper: 3 }).status).toBe("ok");
  });

  it("without a pool TVL the share test alone decides", () => {
    expect(estimateRangeApr(inputs({ 0: 100, 6: 900 }), range)).toEqual({ status: "unavailable", reason: "thin-liquidity" });
  });
});
