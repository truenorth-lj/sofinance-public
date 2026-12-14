import { describe, expect, it } from "vitest";
import { sqrtPriceAtTick } from "@sofinance/engine/protocols/uniswap-v4/tick-math";
import { bitmapWordRange, compressTick, reservesFromTicks, ticksInWord } from "./reserves";

const Q96 = 2 ** 96;
const root = (tick: number) => Number(sqrtPriceAtTick(tick)) / Q96;

/** Closed-form principal of one position, in raw units. */
function position(liquidity: number, lower: number, upper: number, price: number) {
  const [sl, su] = [root(lower), root(upper)];
  const sp = Math.min(Math.max(price, sl), su);
  return { amount0: liquidity * (1 / sp - 1 / su), amount1: liquidity * (sp - sl) };
}

const L = 10n ** 18n;
const close = (actual: bigint, expected: number) => expect(Number(actual) / expected).toBeCloseTo(1, 6);

describe("reservesFromTicks", () => {
  const ticks = [{ tick: -600, liquidityNet: L }, { tick: 600, liquidityNet: -L }];

  it("matches the closed form for a position in range", () => {
    const tick = 10;
    const sqrtPriceX96 = sqrtPriceAtTick(tick);
    const result = reservesFromTicks({ sqrtPriceX96, currentTick: tick, ticks });
    const expected = position(1e18, -600, 600, root(tick));
    close(result.amount0, expected.amount0);
    close(result.amount1, expected.amount1);
    expect(result.liquidityNow).toBe(L);
  });

  it("holds only token0 below the range and only token1 above it", () => {
    const below = reservesFromTicks({ sqrtPriceX96: sqrtPriceAtTick(-900), currentTick: -900, ticks });
    expect(below.amount1).toBe(0n);
    expect(below.amount0 > 0n).toBe(true);
    expect(below.liquidityNow).toBe(0n);
    const above = reservesFromTicks({ sqrtPriceX96: sqrtPriceAtTick(900), currentTick: 900, ticks });
    expect(above.amount0).toBe(0n);
    expect(above.amount1 > 0n).toBe(true);
  });

  it("adds overlapping positions", () => {
    const tick = 100;
    const sqrtPriceX96 = sqrtPriceAtTick(tick);
    const both = reservesFromTicks({
      sqrtPriceX96, currentTick: tick,
      ticks: [{ tick: -600, liquidityNet: L }, { tick: -60, liquidityNet: L }, { tick: 600, liquidityNet: -L }, { tick: 300, liquidityNet: -L }],
    });
    const a = position(1e18, -600, 600, root(tick));
    const b = position(1e18, -60, 300, root(tick));
    close(both.amount0, a.amount0 + b.amount0);
    close(both.amount1, a.amount1 + b.amount1);
    expect(both.liquidityNow).toBe(2n * L);
  });

  it("refuses a tick set that does not net to zero or goes negative", () => {
    const sqrtPriceX96 = sqrtPriceAtTick(0);
    expect(() => reservesFromTicks({ sqrtPriceX96, currentTick: 0, ticks: [{ tick: -600, liquidityNet: L }] })).toThrow(/does not net to zero/);
    expect(() => reservesFromTicks({ sqrtPriceX96, currentTick: 0, ticks: [{ tick: 600, liquidityNet: -L }, { tick: -600, liquidityNet: L - 1n }] })).toThrow();
    expect(reservesFromTicks({ sqrtPriceX96, currentTick: 0, ticks: [] })).toEqual({ amount0: 0n, amount1: 0n, liquidityNow: 0n });
  });
});

describe("bitmap helpers", () => {
  it("decodes set bits to tick numbers, including negative words", () => {
    expect(ticksInWord(0, 0b101n, 10)).toEqual([0, 20]);
    expect(ticksInWord(-1, 1n << 255n, 10)).toEqual([-10]);
    expect(ticksInWord(3, 0n, 1)).toEqual([]);
  });

  it("floors negative ticks and spans the whole tick range", () => {
    expect(compressTick(-1, 10)).toBe(-1);
    expect(compressTick(-10, 10)).toBe(-1);
    expect(compressTick(-11, 10)).toBe(-2);
    const { first, last } = bitmapWordRange(1);
    expect(first).toBeLessThan(0);
    expect(last).toBeGreaterThan(0);
    expect(first * 256).toBeLessThanOrEqual(-887272);
    expect((last + 1) * 256).toBeGreaterThan(887272);
  });
});
