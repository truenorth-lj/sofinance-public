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

describe("CLMM range-edge add sizing", () => {
  it("reproduces the Byreal SPCX/SPCXx 6021 failure and keeps the moved-price amounts inside the new caps", () => {
    const tickLower = 46052;
    const tickUpper = 46062;
    const math = byrealMath(tickLower, tickUpper);
    const sqrt = byrealSqrtPriceAtTick(46060);
    // Incident: pool tick 46060, just below the upper edge. Available amounts match that in-range ratio.
    const probe = math.amountsForLiquidity(2_784_810_741_925n, sqrt);
    const available0 = probe.amount0 + 50_000n;
    const available1 = probe.amount1 + 50_000n;
    const moved = scaleSqrtPrice(sqrt, 10_000n - 5n, 10_000n); // ~0.5 bp price drop, as in the incident
    const old = oldStyle(math, sqrt, available0, available1, SLIPPAGE_BPS);
    const oldAfter = math.amountsForLiquidity(old.liquidity, moved);
    expect(oldAfter.amount0).toBeGreaterThan(old.amount0Max);
    expect(Number(oldAfter.amount0) / Number(old.required.amount0)).toBeGreaterThan(1.3);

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
  });

  it("keeps an Orca near-upper-edge deposit inside its caps after the same ~0.5 bp drop", () => {
    const tickLower = 46052;
    const tickUpper = 46062;
    const math = orcaMath(tickLower, tickUpper);
    const sqrt = orcaTickIndexToSqrtPrice(46060);
    const probe = math.amountsForLiquidity(2_784_810_741_925n, sqrt);
    const available0 = probe.amount0 + 50_000n;
    const available1 = probe.amount1 + 50_000n;
    const moved = scaleSqrtPrice(sqrt, 10_000n - 5n, 10_000n);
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
});
