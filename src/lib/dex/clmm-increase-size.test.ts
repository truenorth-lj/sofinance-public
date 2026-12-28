import { describe, expect, it } from "vitest";
import { SLIPPAGE_BPS } from "@sofinance/engine/ids";
import { padAmountMax, toleranceLiquidity } from "@sofinance/engine/quote-math";
import { byrealAmountsForLiquidity, byrealLiquidityForAmounts, byrealSqrtPriceAtTick } from "@sofinance/engine/protocols/byreal/amounts";
import { orcaAmountsForLiquidityRoundUp, orcaLiquidityForAmounts } from "@sofinance/engine/protocols/orca/liquidity";
import { orcaTickIndexToSqrtPrice } from "@sofinance/engine/protocols/orca/position";
import { scaleSqrtPrice, sizeClmmIncrease, type ClmmAmountMath } from "./clmm-increase-size";

const byrealMath = (tickLower: number, tickUpper: number): ClmmAmountMath => ({
  sqrtPriceAtTick: byrealSqrtPriceAtTick,
  liquidityForAmounts: (sqrt, amount0, amount1) => byrealLiquidityForAmounts(sqrt, tickLower, tickUpper, amount0, amount1),
  amountsForLiquidity: (liquidity, sqrt) => byrealAmountsForLiquidity(liquidity, sqrt, tickLower, tickUpper, true),
});

const orcaMath = (tickLower: number, tickUpper: number): ClmmAmountMath => ({
  sqrtPriceAtTick: orcaTickIndexToSqrtPrice,
  liquidityForAmounts: (sqrt, amount0, amount1) => orcaLiquidityForAmounts(sqrt, tickLower, tickUpper, amount0, amount1),
  amountsForLiquidity: (liquidity, sqrt) => {
    const amounts = orcaAmountsForLiquidityRoundUp(liquidity, sqrt, tickLower, tickUpper);
    return { amount0: amounts.amountA, amount1: amounts.amountB };
  },
});

/** Old Byreal/Orca add sizing: liquidity at the current price, caps padded by a flat 50 bps. */
function oldStyle(math: ClmmAmountMath, sqrt: bigint, available0: bigint, available1: bigint, toleranceBps: number) {
  const liquidity = toleranceLiquidity(math.liquidityForAmounts(sqrt, available0, available1), toleranceBps);
  const required = math.amountsForLiquidity(liquidity, sqrt);
  return {
    liquidity,
    amount0Max: required.amount0 === 0n ? 0n : padAmountMax(required.amount0, available0, toleranceBps),
    amount1Max: required.amount1 === 0n ? 0n : padAmountMax(required.amount1, available1, toleranceBps),
    required,
  };
}

/** Token1-value of deposited amounts over token1-value of the post-swap balances. */
function capitalUtilization(
  sqrtPriceX64: bigint, required0: bigint, required1: bigint, available0: bigint, available1: bigint,
): number {
  const sqrt = Number(sqrtPriceX64) / 2 ** 64;
  const price = sqrt * sqrt;
  const deposited = Number(required0) * price + Number(required1);
  const available = Number(available0) * price + Number(available1);
  return available > 0 ? deposited / available : 0;
}

function centeredAvailable(math: ClmmAmountMath, sqrt: bigint, liquidity: bigint) {
  const probe = math.amountsForLiquidity(liquidity, sqrt);
  return { available0: probe.amount0 + 50_000n, available1: probe.amount1 + 50_000n };
}

describe("CLMM range-edge add sizing", () => {
  it("reproduces the Byreal SPCX/SPCXx 6021 failure and keeps a ~0.5 bp post-swap drop inside the new caps", () => {
    const tickLower = 46052;
    const tickUpper = 46062;
    const math = byrealMath(tickLower, tickUpper);
    const sqrt = byrealSqrtPriceAtTick(46060);
    // Incident: pool tick 46060, just below the upper edge. Available amounts match that in-range ratio.
    const { available0, available1 } = centeredAvailable(math, sqrt, 2_784_810_741_925n);
    // scaleSqrtPrice(..., 99_995, 100_000) is a 0.5 bp token1/token0 price drop, matching 100.0679 → 100.0628.
    const moved = scaleSqrtPrice(sqrt, 99_995n, 100_000n);
    const old = oldStyle(math, sqrt, available0, available1, SLIPPAGE_BPS);
    const oldAfter = math.amountsForLiquidity(old.liquidity, moved);
    expect(oldAfter.amount0).toBeGreaterThan(old.amount0Max);
    expect(Number(oldAfter.amount0) / Number(old.required.amount0)).toBeGreaterThan(1.2);

    const sized = sizeClmmIncrease({
      math, sqrtPriceX64: sqrt, tickLower, tickUpper, available0, available1, toleranceBps: SLIPPAGE_BPS,
    });
    expect(sized.liquidity).toBeGreaterThan(0n);
    const after = math.amountsForLiquidity(sized.liquidity, moved);
    expect(after.amount0).toBeLessThanOrEqual(sized.amount0Max);
    expect(after.amount1).toBeLessThanOrEqual(sized.amount1Max);
    expect(sized.amount0Max).toBeLessThanOrEqual(available0);
    expect(sized.amount1Max).toBeLessThanOrEqual(available1);
    expect(sized.required0).toBeLessThanOrEqual(available0);
    expect(sized.required1).toBeLessThanOrEqual(available1);
    // Surviving a 2 bp drift two ticks below the upper bound shrinks liquidity,
    // but still deploys about half the capital instead of the previous ~20%.
    expect(capitalUtilization(sqrt, sized.required0, sized.required1, available0, available1)).toBeGreaterThan(0.45);

    const moved2bp = scaleSqrtPrice(sqrt, 9_998n, 10_000n);
    const after2bp = math.amountsForLiquidity(sized.liquidity, moved2bp);
    expect(after2bp.amount0).toBeLessThanOrEqual(sized.amount0Max);
    expect(after2bp.amount1).toBeLessThanOrEqual(sized.amount1Max);
  });

  it("keeps an Orca near-upper-edge deposit inside its caps after the same ~0.5 bp drop", () => {
    const tickLower = 46052;
    const tickUpper = 46062;
    const math = orcaMath(tickLower, tickUpper);
    const sqrt = orcaTickIndexToSqrtPrice(46060);
    const { available0, available1 } = centeredAvailable(math, sqrt, 2_784_810_741_925n);
    const moved = scaleSqrtPrice(sqrt, 99_995n, 100_000n);
    const old = oldStyle(math, sqrt, available0, available1, SLIPPAGE_BPS);
    expect(math.amountsForLiquidity(old.liquidity, moved).amount0).toBeGreaterThan(old.amount0Max);

    const sized = sizeClmmIncrease({
      math, sqrtPriceX64: sqrt, tickLower, tickUpper, available0, available1, toleranceBps: SLIPPAGE_BPS,
    });
    const after = math.amountsForLiquidity(sized.liquidity, moved);
    expect(after.amount0).toBeLessThanOrEqual(sized.amount0Max);
    expect(after.amount1).toBeLessThanOrEqual(sized.amount1Max);
    expect(sized.amount0Max).toBeLessThanOrEqual(available0);
    expect(sized.amount1Max).toBeLessThanOrEqual(available1);
    expect(capitalUtilization(sqrt, sized.required0, sized.required1, available0, available1)).toBeGreaterThan(0.45);
  });

  it("does not over-shrink a mid-range Byreal deposit when the flat pad already covers the band", () => {
    const tickLower = 45000;
    const tickUpper = 47000;
    const math = byrealMath(tickLower, tickUpper);
    const sqrt = byrealSqrtPriceAtTick(46000);
    const available0 = 5_000_000n;
    const available1 = 5_000_000n;
    const old = oldStyle(math, sqrt, available0, available1, SLIPPAGE_BPS);
    const sized = sizeClmmIncrease({
      math, sqrtPriceX64: sqrt, tickLower, tickUpper, available0, available1, toleranceBps: SLIPPAGE_BPS,
    });
    expect(sized.liquidity).toBe(old.liquidity);
    expect(sized.amount0Max).toBe(old.amount0Max);
    expect(sized.amount1Max).toBe(old.amount1Max);
  });

  it.each([
    ["Tight", 5],
    ["Standard", 30],
    ["Wide", 100],
  ] as const)("keeps a centered %s (±%s bps) deposit above 95%% capital utilization", (_name, halfWidthBps) => {
    const tick = 46000;
    const tickLower = tick - halfWidthBps;
    const tickUpper = tick + halfWidthBps;
    const math = byrealMath(tickLower, tickUpper);
    const sqrt = byrealSqrtPriceAtTick(tick);
    const { available0, available1 } = centeredAvailable(math, sqrt, 2_784_810_741_925n);
    const sized = sizeClmmIncrease({
      math, sqrtPriceX64: sqrt, tickLower, tickUpper, available0, available1, toleranceBps: SLIPPAGE_BPS,
    });
    expect(sized.amount0Max).toBeLessThanOrEqual(available0);
    expect(sized.amount1Max).toBeLessThanOrEqual(available1);
    expect(capitalUtilization(sqrt, sized.required0, sized.required1, available0, available1)).toBeGreaterThan(0.95);
    const old = oldStyle(math, sqrt, available0, available1, SLIPPAGE_BPS);
    expect(sized.liquidity).toBe(old.liquidity);
  });

  it("documents that scaleSqrtPrice with 10_000-5 / 10_000 is a 5 bp price move, about 2.5 bp in sqrtPrice", () => {
    const sqrt = byrealSqrtPriceAtTick(46060);
    // numer/denom is the token1/token0 price ratio: 5/10_000 is 5 bp in price, not 0.5 bp.
    const moved = scaleSqrtPrice(sqrt, 10_000n - 5n, 10_000n);
    const priceRatio = Number(moved) ** 2 / Number(sqrt) ** 2;
    expect(priceRatio).toBeGreaterThan(0.9994);
    expect(priceRatio).toBeLessThan(0.9996);
  });
});
