import BN from "bn.js";
import { describe, expect, it } from "vitest";
import { LiquidityMathUtil } from "../raydium/liquidity-math";
import { orcaAmountsForLiquidityRoundUp, orcaLiquidityForAmounts } from "./liquidity";
import { orcaAmountsForLiquidity, orcaTickIndexToSqrtPrice } from "./position";

const bn = (value: bigint) => new BN(value.toString());
const cases = [
  { tick: 15, lower: 9, upper: 29 },
  { tick: -20_000, lower: -20_480, upper: -19_360 },
  { tick: 70_000, lower: 69_000, upper: 71_000 },
  { tick: 5, lower: 9, upper: 29 },
  { tick: 40, lower: 9, upper: 29 },
];

describe("Orca liquidity sizing", () => {
  it("matches the Raydium SDK's Q64.64 liquidity math (the same CLMM formulas)", () => {
    for (const { tick, lower, upper } of cases) {
      const sqrt = orcaTickIndexToSqrtPrice(tick) + 12_345n;
      const [a, b] = [1_234_567_891n, 987_654_321n];
      const ours = orcaLiquidityForAmounts(sqrt, lower, upper, a, b);
      const theirs = LiquidityMathUtil.getLiquidityFromAmounts(bn(sqrt), bn(orcaTickIndexToSqrtPrice(lower)), bn(orcaTickIndexToSqrtPrice(upper)), bn(a), bn(b));
      expect(ours.toString()).toBe(theirs.toString());
      const up = orcaAmountsForLiquidityRoundUp(ours, sqrt, lower, upper);
      const sdk = LiquidityMathUtil.getAmountsForLiquidity(bn(sqrt), bn(orcaTickIndexToSqrtPrice(lower)), bn(orcaTickIndexToSqrtPrice(upper)), bn(ours), true);
      expect([up.amountA.toString(), up.amountB.toString()]).toEqual([sdk.amountA.toString(), sdk.amountB.toString()]);
    }
  });

  it("never charges more than the amounts it was sized from, and rounds up over the withdraw estimate", () => {
    for (const { tick, lower, upper } of cases) {
      const sqrt = orcaTickIndexToSqrtPrice(tick);
      const [a, b] = [50_000_000n, 70_000_000n];
      const liquidity = orcaLiquidityForAmounts(sqrt, lower, upper, a, b);
      expect(liquidity).toBeGreaterThan(0n);
      const charged = orcaAmountsForLiquidityRoundUp(liquidity, sqrt, lower, upper);
      expect(charged.amountA).toBeLessThanOrEqual(a);
      expect(charged.amountB).toBeLessThanOrEqual(b);
      const down = orcaAmountsForLiquidity(liquidity, sqrt, lower, upper);
      expect(charged.amountA - down.amountA).toBeGreaterThanOrEqual(0n);
      expect(charged.amountA - down.amountA).toBeLessThanOrEqual(1n);
      expect(charged.amountB - down.amountB).toBeGreaterThanOrEqual(0n);
      expect(charged.amountB - down.amountB).toBeLessThanOrEqual(1n);
    }
  });

  it("refuses an inverted range", () => {
    expect(() => orcaLiquidityForAmounts(orcaTickIndexToSqrtPrice(0), 10, 10, 1n, 1n)).toThrow(/lower tick/);
  });
});
