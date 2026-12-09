import { describe, expect, it } from "vitest";
import { assembleListedPools, formatFeeTier, parseGeckoPoolPage } from "./parse";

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
  it("formats a fee percent and does not treat the pool-name percent as the fee", () => {
    expect(formatFeeTier(0.016)).toBe("0.016%");
    expect(formatFeeTier(0.05)).toBe("0.05%");
    expect(formatFeeTier(2)).toBe("2%");
    const parsed = parseGeckoPoolPage(page);
    expect(parsed.pools.every((pool) => pool.feePct === null)).toBe(true);
  });

  it("keeps verified Aerodrome and Uniswap v4 pools and drops the rest", () => {
    const onchain = new Map<string, string | null>([
      [NVDA, "NVDAc"],
      ["0xb2000000000000000000000000000000000000aa", "NOPE"],
    ]);
    const pools = assembleListedPools({ pages: [{ body: page }], onchainSymbols: onchain, minTvlUsd: 1000 });
    expect(pools.map((pool) => [pool.venue, pool.poolId, pool.feeTier, pool.volumeWindow, pool.note])).toEqual([
      ["aerodrome-slipstream", AERO, null, "24h", "Fees not guaranteed"],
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
    expect(parsed.pools[0]?.feePct).toBeNull();
  });

  it("keeps lowercase c-stock symbols, including the dot in BRK.Bc", () => {
    const stocks = [
      ["wdcc", "0xb2000000000000000000008fde21a1f5c69fec0b", "0x8468bfd8a3c5bb04c44dabf3329d7902f340b12b", "western-digital-corporation-coinbase-tokenized-stock", "WDCc"],
      ["nowc", "0xb20000000000000000000082cd2c7801305808df", "0xe2935cd42271a31afdedaeebc1e491214202e6b0", "servicenow-inc-coinbase-tokenized-stock", "NOWc"],
      ["litec", "0xb200000000000000000000eda6c2c6f11e0f838f", "0x16b8228cd097865d8f5a534b95e42e17d84551b0", "lumentum-holdings-inc-coinbase-tokenized-stock", "LITEc"],
      ["brk.bc", "0xb20000000000000000000024170488e788cbbcb4", "0xbc5682de77d729397739982a577b7963ef2f6556", "berkshire-hathaway-inc-class-b-coinbase-tokenized-stock", "BRK.Bc"],
      ["adbec", "0xb20000000000000000000034533ed3961f222cd4", "0x80997e422e1d03f8d41fe831a306df674128050d", "adobe-inc-coinbase-tokenized-stock", "ADBEc"],
      ["snowc", "0xb2000000000000000000004acdc9a922fcfbcc7f", "0x20812d6c78d972eea8df85319ec721db1e67b31f", "snowflake-inc-coinbase-tokenized-stock", "SNOWc"],
    ] as const;
    const onchain = new Map<string, string | null>();
    const body = {
      data: stocks.map(([symbol, tokenAddress, poolId]) => pool(poolId, `${symbol} / usdc 0.05%`, "aero-slipstream-base", "210000", "1000", tokenAddress, USDC)),
      included: [
        ...stocks.map(([symbol, tokenAddress, , coinId]) => token(tokenAddress, symbol, coinId)),
        token(USDC, "usdc", "usd-coin"),
      ],
    };
    for (const [, tokenAddress, , , canonical] of stocks) onchain.set(tokenAddress, canonical === "BRK.Bc" ? "brk.bc" : canonical);
    const listed = assembleListedPools({ pages: [{ body }], onchainSymbols: onchain, minTvlUsd: 1000 });
    expect(listed.map((row) => row.token)).toEqual(["ADBEc", "BRK.Bc", "LITEc", "NOWc", "SNOWc", "WDCc"]);
    expect(listed.find((row) => row.token === "BRK.Bc")?.verification.onchainSymbol).toBe("BRK.Bc");
    expect(listed.every((row) => row.quote === "USDC")).toBe(true);
  });
});
