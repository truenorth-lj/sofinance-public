import { beforeEach, describe, expect, it, vi } from "vitest";
import { ThrottleGate } from "@/lib/range-apr/throttle-gate";
import { clearBaseStockCache, listBaseStockPools, suggestRangeForPool } from "./load";

vi.mock("server-only", () => ({}));

const NVDA = "0xb20000000000000000000078ee7ce2fe4908108c";
const USDC = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913";
const AERO = "0xf668e21993f0acd7ab00bb1cfbaed0df28a3c8ec";
const V4 = "0xc8c52ec416fe9d3b6e70a2e4ccde7cece3b8318d109a1aa1bbc7e0980c4fe985";
const END = Date.UTC(2026, 11, 9, 21, 0, 0) / 1000;
const SYMBOL = "0x000000000000000000000000000000000000000000000000000000000000002000000000000000000000000000000000000000000000000000000000000000054e5644416300000000000000000000000000000000000000000000000000000000";

function token(address: string, symbol: string, coinId: string) {
  return { id: `base_${address}`, type: "token", attributes: { address, symbol, name: symbol, coingecko_coin_id: coinId } };
}

function pool(address: string, name: string, dex: string, tvl: string, volume: string) {
  return {
    attributes: { address, name, reserve_in_usd: tvl, volume_usd: { h24: volume } },
    relationships: {
      base_token: { data: { id: `base_${NVDA}`, type: "token" } },
      quote_token: { data: { id: `base_${USDC}`, type: "token" } },
      dex: { data: { id: dex, type: "dex" } },
    },
  };
}

const included = [token(NVDA, "NVDAc", "nvidia-coinbase-tokenized-stock"), token(USDC, "USDC", "usd-coin"), token("0x5555555555555555555555555555555555555555", "MEME", "meme-token")];
const dexPage = {
  data: [
    pool(AERO, "NVDAc / USDC 0.352%", "aero-slipstream-base", "4000000", "30000000"),
    {
      attributes: { address: "0x4444444444444444444444444444444444444444", name: "NVDAc / MEME 1%", reserve_in_usd: "50000", volume_usd: { h24: "10" } },
      relationships: {
        base_token: { data: { id: `base_${NVDA}`, type: "token" } },
        quote_token: { data: { id: "base_0x5555555555555555555555555555555555555555", type: "token" } },
        dex: { data: { id: "uniswap-v4-base", type: "dex" } },
      },
    },
  ],
  included,
};
const searchPage = { data: [pool(V4, "NVDAc / USDC", "uniswap-v4-base", "62000", "35000")], included };
const detail = {
  data: {
    ...pool(V4, "NVDAc / USDC", "uniswap-v4-base", "62000", "35000"),
    attributes: { ...pool(V4, "NVDAc / USDC", "uniswap-v4-base", "62000", "35000").attributes, pool_fee_percentage: "0.3" },
  },
  included,
};

function ohlcv() {
  const list = [];
  for (let hour = 1; hour <= 240; hour += 1) {
    const close = 100 + (hour % 5);
    list.push([END - hour * 3600, close, close + 0.2, close - 0.2, close, 10]);
  }
  return { data: { attributes: { ohlcv_list: list } }, meta: { base: { symbol: "NVDAc" }, quote: { symbol: "USDC" } } };
}

function fetcher(url: string, init?: RequestInit): Promise<Response> {
  if (init?.method === "POST") return Promise.resolve(new Response(JSON.stringify([{ id: 0, result: SYMBOL }])));
  if (url.includes("/ohlcv/")) return Promise.resolve(Response.json(ohlcv()));
  if (url.endsWith("page=1") && url.includes("aero-slipstream-base")) return Promise.resolve(Response.json(dexPage));
  if (url.includes("query=NVDAc")) return Promise.resolve(Response.json(searchPage));
  if (url.includes(V4)) return Promise.resolve(Response.json(detail));
  return Promise.resolve(Response.json({ data: [], included: [] }));
}

const gate = new ThrottleGate({ minSpacingMs: 0, sleep: async () => {} });

beforeEach(() => clearBaseStockCache());

describe("base stock loader", () => {
  it("lists indexed pools and fills a fee tier the search name left out", async () => {
    const listed = await listBaseStockPools({ fetcher: fetcher as typeof fetch, gate, rpcUrls: ["https://rpc.test/base"], minTvlUsd: 1000 });
    expect(listed.note).toBe("Fees not guaranteed");
    expect(listed.volumeWindow).toBe("24h");
    expect(listed.onchainCheck).toBe("matched");
    expect(listed.pools.some((pool) => pool.quote === "MEME")).toBe(false);
    expect(listed.pools.map((pool) => [pool.venue, pool.feeTier, pool.verification.onchainSymbol])).toEqual([
      ["aerodrome-slipstream", "0.352%", "NVDAc"],
      ["uniswap-v4", "0.3%", "NVDAc"],
    ]);
  });

  it("suggests a range for one verified pool and a custom band", async () => {
    const suggestion = await suggestRangeForPool({
      poolId: V4, window: "7d", priceMin: 90, priceMax: 120, nowSeconds: END,
      fetcher: fetcher as typeof fetch, gate, rpcUrls: ["https://rpc.test/base"],
    });
    expect(suggestion.token).toBe("NVDAc");
    expect(suggestion.venue).toBe("uniswap-v4");
    expect(suggestion.feeTier).toBe("0.3%");
    expect(suggestion.status).toBe("ready");
    expect(suggestion.priceUnit).toBe("USDC per 1 NVDAc");
    expect(suggestion.presets[1]?.name).toBe("Standard");
    expect(suggestion.presets[1]?.label).toMatch(/^In range \d+% of past 7 days$/);
    expect(suggestion.custom?.label).toMatch(/^In range \d+% of past 7 days$/);
    expect(suggestion.session.offHours).toBeGreaterThan(0);
  });

  it("rejects a pool the indexer does not tie to a Coinbase stock", async () => {
    const empty = (async () => Response.json({ data: { attributes: { address: AERO, name: "OTHER / USDC", reserve_in_usd: "1" }, relationships: {} }, included: [] })) as typeof fetch;
    await expect(suggestRangeForPool({ poolId: AERO, fetcher: empty, gate, rpcUrls: ["https://rpc.test/base"] })).rejects.toThrow(/not a verified/);
  });
});
