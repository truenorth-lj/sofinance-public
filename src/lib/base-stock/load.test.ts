import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ThrottleGate } from "@/lib/range-apr/throttle-gate";
import { geckoGate } from "@/lib/pool-metrics/gecko";
import { BASE_STOCK_LIST_FRESH_MS, clearBaseStockCache, GECKO_FAILURE_BACKOFF_BASE_MS, listBaseStockPools, prewarmBaseStockPools, suggestRangeForPool } from "./load";
import { DEX_SCAN } from "./venues";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ unstable_cache: (fn: () => Promise<unknown>) => fn }));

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
  if (url.includes("query=nvdac")) return Promise.resolve(Response.json(searchPage));
  if (url.includes(V4)) return Promise.resolve(Response.json(detail));
  return Promise.resolve(Response.json({ data: [], included: [] }));
}

let gate = new ThrottleGate({ minSpacingMs: 0, sleep: async () => {} });

let missingTickerWarn: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  clearBaseStockCache();
  geckoGate.reset();
  gate = new ThrottleGate({ minSpacingMs: 0, sleep: async () => {} });
  missingTickerWarn = vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("base stock loader", () => {
  it("lists indexed pools and leaves the fee empty until an on-chain read decodes", async () => {
    const listed = await listBaseStockPools({ fetcher: fetcher as typeof fetch, gate, rpcUrls: ["https://rpc.test/base"], minTvlUsd: 1000 });
    expect(listed.note).toBe("Fees not guaranteed");
    expect(listed.volumeWindow).toBe("24h");
    expect(listed.onchainCheck).toBe("matched");
    expect(listed.pools.some((pool) => pool.quote === "MEME")).toBe(false);
    expect(listed.pools.map((pool) => [pool.venue, pool.feeTier, pool.verification.onchainSymbol])).toEqual([
      ["aerodrome-slipstream", null, "NVDAc"],
      ["uniswap-v4", null, "NVDAc"],
    ]);
    const filtered = await listBaseStockPools({ token: "nvdac", fetcher: fetcher as typeof fetch, gate, rpcUrls: ["https://rpc.test/base"] });
    expect(filtered.pools.map((pool) => pool.token)).toEqual(["NVDAc", "NVDAc"]);
  });

  it("suggests a range for one verified pool and a custom band", async () => {
    const suggestion = await suggestRangeForPool({
      poolId: V4, window: "7d", priceMin: 90, priceMax: 120, nowSeconds: END,
      fetcher: fetcher as typeof fetch, gate, rpcUrls: ["https://rpc.test/base"],
    });
    expect(suggestion.token).toBe("NVDAc");
    expect(suggestion.venue).toBe("uniswap-v4");
    expect(suggestion.feeTier).toBeNull();
    expect(suggestion.status).toBe("ready");
    expect(suggestion.priceUnit).toBe("USDC per 1 NVDAc");
    expect(suggestion.currentPrice).toBeTypeOf("number");
    expect(suggestion.presets[1]?.name).toBe("Standard");
    expect(suggestion.presets[1]?.label).toMatch(/^In range \d+% of the past 7 days$/);
    expect(suggestion.custom?.label).toMatch(/^In range \d+% of the past 7 days$/);
    expect(suggestion.session.offHours).toBeGreaterThan(0);
  });

  it("resolves a lowercase ticker to the highest-TVL verified pool", async () => {
    const wdc = "0xb2000000000000000000008fde21a1f5c69fec0b";
    const poolId = "0x8468bfd8a3c5bb04c44dabf3329d7902f340b12b";
    const included = [token(wdc, "wdcc", "western-digital-corporation-coinbase-tokenized-stock"), token(USDC, "usdc", "usd-coin")];
    const row = {
      attributes: { address: poolId, name: "wdcc / USDC 0.049%", reserve_in_usd: "210000", volume_usd: { h24: "1000" } },
      relationships: {
        base_token: { data: { id: `base_${wdc}`, type: "token" } },
        quote_token: { data: { id: `base_${USDC}`, type: "token" } },
        dex: { data: { id: "aero-slipstream-base", type: "dex" } },
      },
    };
    const wdccFetcher = (async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: "0x" }));
      if (url.includes("/ohlcv/")) return Response.json(ohlcv());
      if (url.includes("aero-slipstream-base") && url.includes("page=1")) return Response.json({ data: [row], included });
      if (url.includes(poolId)) return Response.json({ data: row, included });
      return Response.json({ data: [], included: [] });
    }) as typeof fetch;
    const suggestion = await suggestRangeForPool({
      poolId: "wdcc", window: "7d", nowSeconds: END, fetcher: wdccFetcher, gate, rpcUrls: ["https://rpc.test/base"],
    });
    expect(suggestion.token).toBe("WDCc");
    expect(suggestion.poolId).toBe(poolId);
    expect(suggestion.status).toBe("ready");
  });

  it("does not fetch on startup when live market reads are off", async () => {
    vi.stubEnv("VITEST", "");
    vi.stubEnv("SOFINANCE_STOCK_MARKET_LIVE", "0");
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      prewarmBaseStockPools();
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
      vi.unstubAllEnvs();
    }
  });

  it("shares one list walk when requests arrive during the prewarm", async () => {
    vi.useFakeTimers({ now: Date.now() });
    vi.stubEnv("VITEST", "");
    let dexPages = 0;
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation((async (url: string) => {
      if (String(url).includes("/dexes/") && String(url).includes("page=")) dexPages += 1;
      return Response.json({ data: [], included: [] });
    }) as typeof fetch);
    try {
      prewarmBaseStockPools();
      const pending = Promise.all([listBaseStockPools(), listBaseStockPools()]);
      await vi.runAllTimersAsync();
      await pending;
      // An empty first page ends that dex, so the shared walk reads one page per dex, not a second copy.
      expect(dexPages).toBe(DEX_SCAN.length);
    } finally {
      fetchSpy.mockRestore();
      vi.useRealTimers();
      vi.unstubAllEnvs();
      clearBaseStockCache();
    }
  });

  it("backs off when Gecko fails, then continues", async () => {
    let now = 0;
    const sleeps: number[] = [];
    const pause = async (ms: number) => {
      sleeps.push(ms);
      now += ms;
    };
    const gate = new ThrottleGate({ minSpacingMs: 0, minCooldownMs: 0, maxCooldownMs: 60_000, now: () => now, sleep: pause });
    let failures = 0;
    const failing = (async (url: string) => {
      if (String(url).includes("aero-slipstream-base") && String(url).includes("page=1") && failures < 2) {
        failures += 1;
        return new Response("unavailable", { status: 503 });
      }
      return Response.json({ data: [], included: [] });
    }) as typeof fetch;
    await listBaseStockPools({ fetcher: failing, gate, rpcUrls: ["https://rpc.test/base"], sleep: pause });
    expect(sleeps.slice(0, 2)).toEqual([GECKO_FAILURE_BACKOFF_BASE_MS, GECKO_FAILURE_BACKOFF_BASE_MS * 2]);
  });

  it("uses the shared GeckoTerminal gate spacing", async () => {
    let now = 0;
    const sleeps: number[] = [];
    const shared = new ThrottleGate({
      minSpacingMs: 250,
      now: () => now,
      sleep: async (ms) => {
        sleeps.push(ms);
        now += ms;
      },
    });
    await shared.run(async () => 1);
    await shared.run(async () => 2);
    expect(sleeps).toEqual([250]);
    expect(geckoGate).toBeDefined();
  });

  it("reuses a listed pool instead of refetching pool details, and serves last-good candles after a 429", async () => {
    const urls: string[] = [];
    let candleStatus = 200;
    const tracking = (async (url: string, init?: RequestInit) => {
      urls.push(String(url));
      if (String(url).includes("/ohlcv/") && candleStatus !== 200) {
        return new Response("{}", { status: candleStatus, headers: { "retry-after": "2" } });
      }
      return fetcher(String(url), init);
    }) as typeof fetch;
    const localGate = new ThrottleGate({ minSpacingMs: 0, sleep: async () => {} });
    const started = Date.now();
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(started);
      const first = await suggestRangeForPool({
        poolId: V4, window: "7d", nowSeconds: END, fetcher: tracking, gate: localGate, rpcUrls: ["https://rpc.test/base"],
      });
      expect(first.status).toBe("ready");
      expect(urls.some((url) => url.includes(`/pools/${V4}`) && !url.includes("/ohlcv/"))).toBe(false);
      candleStatus = 429;
      vi.setSystemTime(started + 31 * 60_000);
      const stale = await suggestRangeForPool({
        poolId: V4, window: "7d", nowSeconds: END, fetcher: tracking, gate: localGate, rpcUrls: ["https://rpc.test/base"],
      });
      expect(stale.status).toBe("ready");
      expect(stale.stale).toBe(true);
      expect(stale.degraded).toMatch(/last-good/);
      expect(stale.reason).toMatch(/may be out of date/);
      expect(stale.as_of).toBe(first.as_of);
      expect(stale.as_of).toMatch(/^\d{4}-\d{2}-\d{2}T/);
      expect(stale.presets.length).toBe(first.presets.length);
    } finally {
      vi.useRealTimers();
    }
  });

  it("returns a degraded unavailable suggestion when candles 429 and nothing is cached", async () => {
    const limited = (async (url: string, init?: RequestInit) => {
      if (String(url).includes("/ohlcv/")) return new Response("{}", { status: 429, headers: { "retry-after": "2" } });
      return fetcher(String(url), init);
    }) as typeof fetch;
    const suggestion = await suggestRangeForPool({
      poolId: V4, window: "7d", nowSeconds: END, fetcher: limited,
      gate: new ThrottleGate({ minSpacingMs: 0, sleep: async () => {} }),
      rpcUrls: ["https://rpc.test/base"],
    });
    expect(suggestion.status).toBe("unavailable");
    expect(suggestion.degraded).toMatch(/temporarily unavailable/);
    expect(suggestion.presets).toEqual([]);
  });

  it("looks up a known ticker missing from the page walk and warns when one is still missing", async () => {
    const litec = "0xb200000000000000000000eda6c2c6f11e0f838f";
    const poolId = "0x16b8228cd097865d8f5a534b95e42e17d84551b0";
    const included = [token(litec, "litec", "lumentum-holdings-inc-coinbase-tokenized-stock"), token(USDC, "USDC", "usd-coin")];
    const row = {
      attributes: { address: poolId, name: "LITEc / USDC 0.05%", reserve_in_usd: "210000", volume_usd: { h24: "1000" } },
      relationships: {
        base_token: { data: { id: `base_${litec}`, type: "token" } },
        quote_token: { data: { id: `base_${USDC}`, type: "token" } },
        dex: { data: { id: "aero-slipstream-base", type: "dex" } },
      },
    };
    const lookup = (async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") return new Response(JSON.stringify([{ id: 0, result: "0x" }]));
      if (String(url).includes("query=litec")) return Response.json({ data: [row], included });
      return Response.json({ data: [], included: [] });
    }) as typeof fetch;
    const listed = await listBaseStockPools({ fetcher: lookup, gate, rpcUrls: ["https://rpc.test/base"], minTvlUsd: 1000 });
    expect(listed.pools.map((pool) => pool.token)).toEqual(["LITEc"]);
    const message = missingTickerWarn.mock.calls.map((call: unknown[]) => String(call[0])).join("\n");
    expect(message).toContain("WDCc");
    expect(message.includes("LITEc")).toBe(false);
  });

  it("shares one walk when the persisted list starts before the prewarm", async () => {
    vi.useFakeTimers({ now: Date.now() });
    vi.stubEnv("VITEST", "");
    let dexPages = 0;
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation((async (url: string) => {
      if (String(url).includes("/dexes/") && String(url).includes("page=")) {
        dexPages += 1;
        if (dexPages === 1) prewarmBaseStockPools();
      }
      return Response.json({ data: [], included: [] });
    }) as typeof fetch);
    try {
      const pending = listBaseStockPools();
      await vi.runAllTimersAsync();
      await pending;
      // An empty first page ends that dex, so the shared walk reads one page per dex, not a second copy.
      expect(dexPages).toBe(DEX_SCAN.length);
    } finally {
      fetchSpy.mockRestore();
      vi.useRealTimers();
      vi.unstubAllEnvs();
      clearBaseStockCache();
    }
  });

  it("serves the last list during the failure cooldown and skips the ticker fallback", async () => {
    const nowMs = 5_000;
    let gateNow = nowMs;
    const pause = async (ms: number) => { gateNow += ms; };
    const coolGate = new ThrottleGate({ minSpacingMs: 0, minCooldownMs: 0, maxCooldownMs: 60_000, now: () => gateNow, sleep: pause });
    await listBaseStockPools({
      fetcher: (async () => Response.json({ data: [], included: [] })) as typeof fetch,
      gate: coolGate,
      rpcUrls: ["https://rpc.test/base"],
      sleep: pause,
      nowMs,
    });
    let failures = 0;
    let searches = 0;
    const failing = (async (url: string) => {
      if (String(url).includes("query=")) searches += 1;
      if (String(url).includes("aero-slipstream-base") && String(url).includes("page=1") && failures < 5) {
        failures += 1;
        return new Response("unavailable", { status: 503 });
      }
      return Response.json({ data: [], included: [] });
    }) as typeof fetch;
    await listBaseStockPools({ fetcher: failing, gate: coolGate, rpcUrls: ["https://rpc.test/base"], sleep: pause, nowMs });
    expect(failures).toBeGreaterThan(0);
    const served = await listBaseStockPools({ nowMs });
    expect(served.network).toBe("base");
    searches = 0;
    await listBaseStockPools({ fetcher: failing, gate: coolGate, rpcUrls: ["https://rpc.test/base"], sleep: pause, nowMs });
    expect(searches).toBe(0);
  });

  it("warns when the free-tier page cap still returns pools", async () => {
    const capped = (async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") return new Response(JSON.stringify([{ id: 0, result: "0x" }]));
      const page = Number(new URL(String(url)).searchParams.get("page"));
      // Pages 1–9 are full, so the walk has to reach page 10. An empty page 1 would stop the dex.
      if (String(url).includes("aero-slipstream-base") && page >= 1 && page <= 10) {
        return Response.json({ data: Array.from({ length: page === 10 ? 1 : 20 }, () => ({})), included: [] });
      }
      return Response.json({ data: [], included: [] });
    }) as typeof fetch;
    await listBaseStockPools({ fetcher: capped, gate, rpcUrls: ["https://rpc.test/base"] });
    const message = missingTickerWarn.mock.calls.map((call: unknown[]) => String(call[0])).join("\n");
    expect(message).toContain("free-tier cap");
  });

  it("searches a c-stock it has already seen when a later walk's pages omit it", async () => {
    const zzz = "0xb2000000000000000000000000000000000000aa";
    const poolId = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    const included = [token(zzz, "zzzc", "zzz-coinbase-tokenized-stock"), token(USDC, "USDC", "usd-coin")];
    const row = {
      attributes: { address: poolId, name: "ZZZc / USDC", reserve_in_usd: "210000", volume_usd: { h24: "1000" } },
      relationships: {
        base_token: { data: { id: `base_${zzz}`, type: "token" } },
        quote_token: { data: { id: `base_${USDC}`, type: "token" } },
        dex: { data: { id: "aero-slipstream-base", type: "dex" } },
      },
    };
    let seenOnPage = true;
    const lookup = (async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") return new Response(JSON.stringify([{ id: 0, result: "0x" }]));
      if (seenOnPage && String(url).includes("page=1") && String(url).includes("aero-slipstream-base")) return Response.json({ data: [row], included });
      if (String(url).includes("query=zzzc")) return Response.json({ data: [row], included });
      return Response.json({ data: [], included: [] });
    }) as typeof fetch;
    const first = await listBaseStockPools({ fetcher: lookup, gate, rpcUrls: ["https://rpc.test/base"], minTvlUsd: 1000 });
    expect(first.pools.map((pool) => pool.token)).toContain("ZZZc");
    seenOnPage = false;
    const second = await listBaseStockPools({ fetcher: lookup, gate, rpcUrls: ["https://rpc.test/base"], minTvlUsd: 1000 });
    expect(second.pools.map((pool) => pool.token)).toContain("ZZZc");
  });

  it("rejects a pool the indexer does not tie to a Coinbase stock", async () => {
    const empty = (async () => Response.json({ data: { attributes: { address: AERO, name: "OTHER / USDC", reserve_in_usd: "1" }, relationships: {} }, included: [] })) as typeof fetch;
    await expect(suggestRangeForPool({ poolId: AERO, fetcher: empty, gate, rpcUrls: ["https://rpc.test/base"] })).rejects.toThrow(/not a verified/);
  });

  it("runs one upstream walk for concurrent cold calls, including a filtered one", async () => {
    let calls = 0;
    let release: () => void = () => {};
    const hold = new Promise<void>((resolve) => { release = resolve; });
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation((async (url: string, init?: RequestInit) => {
      calls += 1;
      await hold;
      return fetcher(String(url), init);
    }) as typeof fetch);
    try {
      const pending = Promise.all([
        listBaseStockPools(),
        listBaseStockPools({ token: "NVDAc", minTvlUsd: 50_000 }),
      ]);
      const start = Date.now();
      while (calls === 0 && Date.now() - start < 1_000) await new Promise((resolve) => setTimeout(resolve, 10));
      expect(calls).toBeGreaterThan(0);
      await new Promise((resolve) => setTimeout(resolve, 30));
      const mid = calls;
      await new Promise((resolve) => setTimeout(resolve, 30));
      expect(calls).toBe(mid);
      expect(mid).toBe(1);
      release();
      const [all, filtered] = await pending;
      expect(all.pools.length).toBeGreaterThan(0);
      expect(filtered.pools.length).toBeGreaterThan(0);
      expect(filtered.pools.every((pool) => pool.token === "NVDAc")).toBe(true);
      expect(filtered.minTvlUsd).toBe(50_000);
    } finally {
      release();
      fetchSpy.mockRestore();
    }
  }, 20_000);

  it("filters token and minTvlUsd from the cached snapshot without fetching again", async () => {
    let calls = 0;
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation((async (url: string, init?: RequestInit) => {
      calls += 1;
      return fetcher(String(url), init);
    }) as typeof fetch);
    try {
      const all = await listBaseStockPools();
      expect(all.pools.map((pool) => pool.token)).toContain("NVDAc");
      const afterWarm = calls;
      expect(afterWarm).toBeGreaterThan(0);
      const filtered = await listBaseStockPools({ token: "nvdac", minTvlUsd: 1_000_000 });
      expect(calls).toBe(afterWarm);
      expect(filtered.minTvlUsd).toBe(1_000_000);
      expect(filtered.pools.length).toBeGreaterThan(0);
      expect(filtered.pools.every((pool) => pool.token === "NVDAc" && pool.tvlUsd >= 1_000_000)).toBe(true);
      const wide = await listBaseStockPools({ minTvlUsd: 0 });
      expect(calls).toBe(afterWarm);
      expect(wide.pools.length).toBeGreaterThanOrEqual(filtered.pools.length);
    } finally {
      fetchSpy.mockRestore();
    }
  }, 20_000);

  it("serves a stale snapshot immediately while a refresh runs in the background", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const unhandled: unknown[] = [];
    const onUnhandled = (error: unknown) => { unhandled.push(error); };
    process.on("unhandledRejection", onUnhandled);
    let release: () => void = () => {};
    const hold = new Promise<void>((resolve) => { release = resolve; });
    let blockRefresh = false;
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation((async (url: string, init?: RequestInit) => {
      if (blockRefresh) {
        await hold;
        throw new Error("refresh failed");
      }
      return fetcher(String(url), init);
    }) as typeof fetch);
    try {
      const warm = await listBaseStockPools();
      expect(warm.pools.some((pool) => pool.token === "NVDAc")).toBe(true);
      blockRefresh = true;
      vi.setSystemTime(Date.now() + BASE_STOCK_LIST_FRESH_MS + 1);
      const raced = await Promise.race([
        listBaseStockPools({ token: "NVDAc" }).then((value) => ({ ok: true as const, value })),
        new Promise<{ ok: false }>((resolve) => setTimeout(() => resolve({ ok: false }), 300)),
      ]);
      expect(raced.ok).toBe(true);
      if (raced.ok) {
        expect(raced.value.pools.length).toBeGreaterThan(0);
        expect(raced.value.pools.every((pool) => pool.token === "NVDAc")).toBe(true);
      }
      release();
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(unhandled).toEqual([]);
    } finally {
      release();
      process.off("unhandledRejection", onUnhandled);
      fetchSpy.mockRestore();
      vi.useRealTimers();
    }
  }, 20_000);
});
