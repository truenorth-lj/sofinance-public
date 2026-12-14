import { getAddress } from "viem";
import { describe, expect, it } from "vitest";
import { BASE_SWAP_FEE_BPS, USDC } from "./addresses";
import { basePoolById, BASE_POOLS, platformFeeRaw } from "./catalog";
import { swappedLegRaw } from "./fee";
import { depositTargets, swappedInput } from "./liquidity";
import { sqrtPriceAtTick } from "../uniswap-v4/tick-math";

const lbtc = basePoolById("0xa44d3bb767d953711ea4bce8c0f01f4d7d299af6")!;
const token1Only = { tickLower: -30, tickUpper: -14 };

describe("Base swapped-leg fee", () => {
  it("lists the nine same-asset pools and no others", () => {
    expect(BASE_POOLS).toHaveLength(9);
    expect(BASE_POOLS.map((pool) => pool.venue).sort()).toEqual([
      "aerodrome-slipstream", "aerodrome-slipstream", "aerodrome-slipstream",
      "uniswap-v3-base", "uniswap-v3-base", "uniswap-v3-base", "uniswap-v3-base", "uniswap-v3-base",
      "uniswap-v4-base",
    ]);
    expect(BASE_POOLS.some((pool) => pool.labelA === "EURC" || pool.labelB === "EURC")).toBe(false);
  });

  it("charges nothing when the deposited pool token is the only side the range holds", () => {
    const amount = 1_000_000n;
    expect(swappedLegRaw({ token: lbtc.token1.address, amountRaw: amount, pool: lbtc, tickCurrent: lbtc.tickCurrent, sqrtPriceX96: lbtc.sqrtPriceX96, ...token1Only })).toBe(0n);
    expect(platformFeeRaw(0n)).toBe(0n);
  });

  it("charges 10 bps of the whole amount when the input is not a pool token", () => {
    const amount = 1_000_000n;
    expect(swappedLegRaw({ token: USDC, amountRaw: amount, pool: lbtc, tickCurrent: lbtc.tickCurrent, sqrtPriceX96: lbtc.sqrtPriceX96, ...token1Only })).toBe(amount);
    expect(platformFeeRaw(amount)).toBe(1_000n);
  });

  it("charges the concentrated-liquidity share of an in-range pool-token deposit", () => {
    const amount = 10_000n;
    const inside = { tickLower: lbtc.tickCurrent - 10, tickUpper: lbtc.tickCurrent + 10 };
    const sqrtPriceX96 = sqrtPriceAtTick(lbtc.tickCurrent);
    const targets = depositTargets(sqrtPriceX96, inside.tickLower, inside.tickUpper);
    const expected = swappedInput({
      side: 1, amount, targets, sqrtPriceX96, feePips: lbtc.feePips, platformFeeBps: BASE_SWAP_FEE_BPS,
    }).swapped;
    expect(swappedLegRaw({ token: lbtc.token1.address, amountRaw: amount, pool: lbtc, tickCurrent: lbtc.tickCurrent, ...inside })).toBe(expected);
    expect(expected).toBeGreaterThan(0n);
    expect(expected).toBeLessThan(amount);
  });

  it("uses the live tick for the fee base, not the catalog tick", () => {
    const amount = 10_000n;
    const range = { tickLower: -30, tickUpper: -14 };
    expect(lbtc.tickCurrent).toBeGreaterThanOrEqual(range.tickUpper);
    expect(swappedLegRaw({
      token: lbtc.token1.address, amountRaw: amount, pool: lbtc,
      tickCurrent: lbtc.tickCurrent, sqrtPriceX96: lbtc.sqrtPriceX96, ...range,
    })).toBe(0n);
    const liveTick = -40;
    expect(liveTick).not.toBe(lbtc.tickCurrent);
    expect(swappedLegRaw({ token: lbtc.token1.address, amountRaw: amount, pool: lbtc, tickCurrent: liveTick, ...range })).toBe(amount);
  });

  it("treats a checksum and a lowercase address as the same token", () => {
    const amount = 4_000n;
    const lower = lbtc.token1.address.toLowerCase();
    expect(swappedLegRaw({ token: lower, amountRaw: amount, pool: lbtc, tickCurrent: lbtc.tickCurrent, sqrtPriceX96: lbtc.sqrtPriceX96, ...token1Only })).toBe(0n);
    expect(getAddress(lower)).toBe(lbtc.token1.address);
  });
});
