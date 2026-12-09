import { describe, expect, it } from "vitest";
import { assembleListedPools, feePctFromName, formatFeeTier, parseGeckoPoolPage } from "./parse";

const NVDA = "0xb20000000000000000000078ee7ce2fe4908108c";
const USDC = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913";
const AERO = "0xf668e21993f0acd7ab00bb1cfbaed0df28a3c8ec";
const V4 = "0xc8c52ec416fe9d3b6e70a2e4ccde7cece3b8318d109a1aa1bbc7e0980c4fe985";

function token(address: string, symbol: string, coinId: string | null) {
  return {
    id: `base_${address}`,
    type: "token",
    attributes: { address, symbol, name: symbol, coingecko_coin_id: coinId },
  };
}

function pool(address: string, name: string, dex: string, tvl: string, volume: string, base: string, quote: string) {
  return {
    attributes: { address, name, reserve_in_usd: tvl, volume_usd: { h24: volume } },
    relationships: {
      base_token: { data: { id: `base_${base}`, type: "token" } },
      quote_token: { data: { id: `base_${quote}`, type: "token" } },
      dex: { data: { id: dex, type: "dex" } },
    },
  };
}

const page = {
  data: [
    pool(AERO, "NVDAc / USDC 0.352%", "aero-slipstream-base", "4000000", "30000000", NVDA, USDC),
    pool("0x1111111111111111111111111111111111111111", "NVDAc / USDC", "uniswap-v3-base", "50000", "10", NVDA, USDC),
    pool(V4, "NVDAc / USDC", "uniswap-v4-base", "62000", "35000", NVDA, USDC),
    pool("0x2222222222222222222222222222222222222222", "FAKEc / USDC 1%", "aero-slipstream-base", "9000", "10", "0xb2000000000000000000000000000000000000aa", USDC),
    pool("0x3333333333333333333333333333333333333333", "NVDAc / USDC 0.01%", "aero-slipstream-base", "10", "1", NVDA, USDC),
  ],
  included: [
    token(NVDA, "NVDAc", "nvidia-coinbase-tokenized-stock"),
    token(USDC, "USDC", "usd-coin"),
    token("0xb2000000000000000000000000000000000000aa", "FAKEc", "fake-coinbase-tokenized-stock"),
  ],
};

describe("gecko pool parsing", () => {
  it("reads a fee from the pool name and formats it", () => {
    expect(feePctFromName("NVDAc / USDC 0.352%")).toBe(0.352);
    expect(feePctFromName("NVDAc / USDC")).toBeNull();
    expect(formatFeeTier(0.352)).toBe("0.352%");
    expect(formatFeeTier(2)).toBe("2%");
  });

  it("keeps verified Aerodrome and Uniswap v4 pools and drops the rest", () => {
    const onchain = new Map<string, string | null>([
      [NVDA, "NVDAc"],
      ["0xb2000000000000000000000000000000000000aa", "NOPE"],
    ]);
    const pools = assembleListedPools({ pages: [{ body: page }], onchainSymbols: onchain, minTvlUsd: 1000 });
    expect(pools.map((pool) => [pool.venue, pool.poolId, pool.feeTier, pool.volumeWindow, pool.note])).toEqual([
      ["aerodrome-slipstream", AERO, "0.352%", "24h", "Fees not guaranteed"],
      ["uniswap-v4", V4, null, "24h", "Fees not guaranteed"],
    ]);
    expect(pools[0]).toMatchObject({
      token: "NVDAc", quote: "USDC", tvlUsd: 4_000_000, volume24hUsd: 30_000_000,
      verification: { indexer: "geckoterminal", coingeckoCoinId: "nvidia-coinbase-tokenized-stock", onchainSymbol: "NVDAc" },
    });
  });

  it("reads one pool resource, not only a list", () => {
    const parsed = parseGeckoPoolPage({
      data: { attributes: { address: V4, name: "NVDAc / USDC", reserve_in_usd: "1", pool_fee_percentage: "0.3" }, relationships: {} },
    });
    expect(parsed.pools[0]?.feePct).toBe(0.3);
  });
});
