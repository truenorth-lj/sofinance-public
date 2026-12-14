import { describe, expect, it } from "vitest";
import { BASE_POOLS } from "@sofinance/engine/protocols/base-cl";
import { BACKFILL_SOURCE, poolAnchor, tvlFromReserves } from "./tvl";
import { TVL_BACKFILL_PREFIX } from "../days";

const Q96 = 2n ** 96n;
const token = (symbol: string, decimals: number) => ({ address: "0x0000000000000000000000000000000000000001" as const, symbol, decimals });

describe("poolAnchor", () => {
  it("gives every catalog pool a Chainlink-priced token", () => {
    const anchors = BASE_POOLS.map((pool) => `${pool.labelA}/${pool.labelB}:${pool.venue}:${poolAnchor(pool).anchor}`);
    expect(anchors).toHaveLength(9);
    expect(anchors.every((entry) => /:(ETH|BTC|USD)$/.test(entry))).toBe(true);
  });

  it("refuses a pool with no priced token instead of guessing", () => {
    expect(() => poolAnchor({ token0: token("AAA", 18), token1: token("BBB", 18) })).toThrow(/No Chainlink-priced token/);
  });

  it("tags backfilled values with the backfill prefix", () => {
    expect(BACKFILL_SOURCE.startsWith(TVL_BACKFILL_PREFIX)).toBe(true);
  });
});

describe("tvlFromReserves", () => {
  it("prices a pool whose anchor is token1 (token0 valued through the pool price)", () => {
    // 8/8 decimals, price 1 cbBTC per token0: 2 + 3 = 5 BTC at 50k.
    const pool = { token0: token("WBTC", 8), token1: token("cbBTC", 8) };
    const result = tvlFromReserves({ pool, amount0Raw: 3n * 10n ** 8n, amount1Raw: 2n * 10n ** 8n, sqrtPriceX96: Q96, anchorUsd: 50_000 });
    expect(result.tvlUsd).toBeCloseTo(250_000, 6);
  });

  it("prices a pool whose anchor is token0, and applies the decimals gap", () => {
    // USDC (6) token0, other token (18): sqrt price 1 means 1e-12 raw ratio, i.e. price 1 after adjustment of 10^(6-18).
    const pool = { token0: token("USDC", 6), token1: token("DAI", 18) };
    const sqrtPriceX96 = Q96 * 10n ** 6n; // price = 1e12 raw token1 per raw token0 = 1 DAI per USDC
    const result = tvlFromReserves({ pool, amount0Raw: 100n * 10n ** 6n, amount1Raw: 50n * 10n ** 18n, sqrtPriceX96, anchorUsd: 1 });
    expect(result.tvlUsd).toBeCloseTo(150, 6);
  });

  it("refuses a non-positive TVL", () => {
    const pool = { token0: token("USDC", 6), token1: token("DAI", 18) };
    expect(() => tvlFromReserves({ pool, amount0Raw: 0n, amount1Raw: 0n, sqrtPriceX96: Q96, anchorUsd: 1 })).toThrow(/not a positive number/);
  });
});
