import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Byte-identical guard for Raydium pools: the response body and headers of GET /api/pool-daily-apr for a Raydium pool
 * are pinned in a file snapshot. The series is the LP share of the pool fee (net of the protocol+fund cut). Upstreams
 * are fixed fixtures; the clock is frozen so ageSeconds / fetchedAt are stable.
 */
vi.mock("server-only", () => ({}));
// unstable_cache keeps only resolved values (as Next does); `nextCache` records what it would have kept.
const nextCache = vi.hoisted(() => new Map<string, unknown>());
vi.mock("next/cache", () => ({
  unstable_cache: (fn: () => Promise<unknown>, keys: string[]) => async () => {
    const value = await fn();
    nextCache.set(keys.join("|"), value);
    return value;
  },
}));
vi.mock("next/server", () => ({ after: () => {} }));
const store = vi.hoisted(() => ({ enabled: false, fail: false, tvlFail: false, tvl: {} as Record<string, { date: string; tvlUsd: number }[]> }));
vi.mock("@/lib/config/rwa-env", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/config/rwa-env")>();
  return { ...actual, getRwaConfig: () => ({ ...actual.getRwaConfig(), enabled: store.enabled }) };
});
vi.mock("@/lib/rwa-store", () => ({
  getRwaStore: () => ({
    request: async (input: { op: string; poolId?: string }) => {
      if (store.fail) throw new Error("store down");
      if (input.op === "meteoraTvlHistory" && store.tvlFail) throw new Error("store down");
      if (input.op === "meteoraTvlHistory") return { points: store.tvl[input.poolId!] ?? [] };
      return [METEORA_TSLA, METEORA_SPCX].map((poolAddress) => ({ pair: { poolAddress, protocol: "meteora-dlmm", mintA: "MintA", mintB: "MintB", blocked: false } }));
    },
  }),
}));

import { DATAPI_POOL_SPCX, DATAPI_POOL_TSLA_TSLAX, DATAPI_VOLUME_SPCX, DATAPI_VOLUME_TSLA_TSLAX, RECORDED_AT } from "@/lib/dex/meteora-dlmm/daily-apr-series.fixture";

const RAYDIUM_POOL = "Ray1111111111111111111111111111111111111111";
const METEORA_TSLA = "8k2c9Kiavx5pbWc2dmzhL7vFp11sLgMcKFfSueq8haAh";
const METEORA_SPCX = "5pw5tNUaZJpUCnYjZ1V3gd7XkLbrb4zA9pir4LFph2mj";
const D1 = 1_791_331_200;
const D2 = 1_791_417_600;
const D3 = 1_791_504_000;
const NOW_MS = (D3 + 6 * 3600) * 1000;

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
const raydiumFixtures = async (input: RequestInfo | URL) => {
  const url = String(input instanceof Request ? input.url : input);
  if (url.includes("/pools/info/ids")) {
    return json({ success: true, data: [{ feeRate: 0.0005, tvl: 412_345.67, day: { volume: 98_765.4, volumeFee: 49.38, feeApr: 4.37 }, week: { feeApr: 3.91 }, month: { feeApr: 2.88 } }] });
  }
  if (url.includes("/pools/line/liquidity")) {
    return json({ success: true, data: { line: [{ time: D1, liquidity: 380_000.12 }, { time: D2, liquidity: 401_234.5 }, { time: D3, liquidity: 412_345.67 }] } });
  }
  if (url.includes("geckoterminal.com")) {
    return json({ data: { attributes: { ohlcv_list: [[D3, 1, 1, 1, 1, 12_000], [D2, 1, 1, 1, 1, 87_654.32], [D1, 1, 1, 1, 1, 65_432.1]] } } });
  }
  throw new Error(`unexpected url ${url}`);
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW_MS);
  vi.stubGlobal("fetch", vi.fn(raydiumFixtures));
});
afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  store.enabled = false;
  store.fail = false;
  store.tvl = {};
  store.tvlFail = false;
  nextCache.clear();
  (await import("@/lib/pool-daily-apr")).clearPoolDailyAprCache();
  (await import("@/lib/dex/meteora-dlmm/daily-apr-series")).clearMeteoraPoolDailyAprCache();
  (await import("@/lib/dex/meteora-dlmm/pools.server")).clearMeteoraPoolListCache();
});

describe.each([
  ["store off", { enabled: false, fail: false }],
  ["store on (Meteora feed listed)", { enabled: true, fail: false }],
  ["store on but unreadable", { enabled: true, fail: true }],
])("GET /api/pool-daily-apr (Raydium pool, %s)", (_name, state) => {
  beforeEach(() => Object.assign(store, state));
  it("returns byte-identical output to the pre-registry route", async () => {
    const { GET } = await import("./route");
    const response = await GET(new Request(`http://localhost/api/pool-daily-apr?poolId=${RAYDIUM_POOL}`));
    const headers = Object.fromEntries([...response.headers.entries()].sort(([a], [b]) => a.localeCompare(b)));
    const body = await response.text();
    await expect(`${response.status}\n${JSON.stringify(headers, null, 2)}\n${body}\n`).toMatchFileSnapshot("./__snapshots__/raydium-response.txt");
    // Second call is served from the in-memory fast path; pinned too.
    const again = await GET(new Request(`http://localhost/api/pool-daily-apr?poolId=${RAYDIUM_POOL}`));
    await expect(`${again.status}\n${await again.text()}\n`).toMatchFileSnapshot("./__snapshots__/raydium-response-cached.txt");
  });
});

/**
 * Contract: the two listed Meteora RWA pools get a Meteora series through the DEX registry, with non-null daily TVL
 * and APR on every complete day after creation. Upstream bodies are the datapi responses recorded on 2026-11-01.
 */
describe("GET /api/pool-daily-apr (listed Meteora pools, recorded datapi)", () => {
  const recorded: Record<string, { pool: unknown; volume: unknown }> = {
    [METEORA_TSLA]: { pool: DATAPI_POOL_TSLA_TSLAX, volume: DATAPI_VOLUME_TSLA_TSLAX },
    [METEORA_SPCX]: { pool: DATAPI_POOL_SPCX, volume: DATAPI_VOLUME_SPCX },
  };
  beforeEach(() => {
    store.enabled = true;
    vi.setSystemTime(RECORDED_AT * 1000);
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input instanceof Request ? input.url : input));
      if (url.host !== "dlmm.datapi.meteora.ag") throw new Error(`Meteora pool must not reach ${url.host}`);
      const [, , address, kind] = url.pathname.split("/");
      const entry = address ? recorded[address] : undefined;
      if (!entry) return new Response("not found", { status: 404 });
      return json(kind === "volume" ? entry.volume : entry.pool);
    }));
  });

  it.each([
    [METEORA_TSLA, "2026-10-29", 3],
    [METEORA_SPCX, "2026-08-03", 90],
  ])("%s: every point has tvlUsd and aprPct", async (poolId, firstDate, count) => {
    const { GET } = await import("./route");
    const response = await GET(new Request(`http://localhost/api/pool-daily-apr?poolId=${poolId}`));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.poolId).toBe(poolId);
    expect(body.assumptions).toMatch(/Other days use today's TVL/);
    expect(body.feeRate).toBeCloseTo(0.0001, 10);
    expect(body.published.dayFeeApr).toBeGreaterThan(0);
    expect(body.points).toHaveLength(count);
    expect(body.points[0].date).toBe(firstDate);
    expect(body.points.at(-1).date).toBe("2026-10-31");
    for (const point of body.points) {
      expect(point.tvlUsd).toBeGreaterThan(0);
      expect(point.aprPct).not.toBeNull();
      expect(point.aprPct).toBeGreaterThanOrEqual(0);
    }
    expect(body.sources.every((source: string) => source.startsWith("https://dlmm.datapi.meteora.ag/"))).toBe(true);
  });

  it("8k2c 2026-10-30: datapi LP-share fees ÷ current TVL × 365", async () => {
    const { GET } = await import("./route");
    const body = await (await GET(new Request(`http://localhost/api/pool-daily-apr?poolId=${METEORA_TSLA}`))).json();
    const day = body.points.find((point: { date: string }) => point.date === "2026-10-30");
    const row = DATAPI_VOLUME_TSLA_TSLAX.data.find((item) => item.timestamp_str.startsWith("2026-10-30"))!;
    expect(day.volumeUsd).toBe(row.volume);
    expect(day.tvlUsd).toBe(DATAPI_POOL_TSLA_TSLAX.tvl);
    expect(day.aprPct).toBeCloseTo(((row.fees - row.protocol_fees) / DATAPI_POOL_TSLA_TSLAX.tvl) * 365 * 100, 10);
    // Published protocol_fees: the row is served flagged net, so Plan/Calculate do not take the cut again.
    expect(day.feesNetOfProtocol).toBe(true);
  });

  it("a day with a stored daily TVL divides by it; the other days use today's TVL, and the details say so", async () => {
    store.tvl[METEORA_TSLA] = [{ date: "2026-10-30", tvlUsd: 20_000 }];
    const { GET } = await import("./route");
    const body = await (await GET(new Request(`http://localhost/api/pool-daily-apr?poolId=${METEORA_TSLA}`))).json();
    const row = (date: string) => DATAPI_VOLUME_TSLA_TSLAX.data.find((item) => item.timestamp_str.startsWith(date))!;
    const stored = body.points.find((point: { date: string }) => point.date === "2026-10-30");
    expect(stored.tvlUsd).toBe(20_000);
    expect(stored.aprPct).toBeCloseTo(((row("2026-10-30").fees - row("2026-10-30").protocol_fees) / 20_000) * 365 * 100, 10);
    const other = body.points.find((point: { date: string }) => point.date === "2026-10-31");
    expect(other.tvlUsd).toBe(DATAPI_POOL_TSLA_TSLAX.tvl);
    expect(other.aprPct).toBeCloseTo(((row("2026-10-31").fees - row("2026-10-31").protocol_fees) / DATAPI_POOL_TSLA_TSLAX.tvl) * 365 * 100, 10);
    expect(body.assumptions).toMatch(/1 of 3 days use that day's stored TVL\. Other days use today's TVL/);
    expect(body.sources).toContain("SoFinance store: the Meteora datapi pool TVL saved once per UTC day (1 day)");
  });

  it("a success with enough data is kept an hour at the CDN, the same for every visitor (SP-2)", async () => {
    const { GET } = await import("./route");
    const response = await GET(new Request(`http://localhost/api/pool-daily-apr?poolId=${METEORA_SPCX}`, {
      headers: { cookie: "session=abc", authorization: "Bearer x" },
    }));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("public, max-age=0, must-revalidate");
    expect(response.headers.get("cdn-cache-control")).toBe("public, s-maxage=3600, stale-while-revalidate=86400");
    expect(response.headers.get("vercel-cdn-cache-control")).toBe("public, s-maxage=3600, stale-while-revalidate=86400");
    // Nothing user-specific: no Vary, no cookie, and a request with cookies gets the same bytes as one without.
    expect(response.headers.get("vary")).toBeNull();
    expect(response.headers.get("set-cookie")).toBeNull();
    const anonymous = await GET(new Request(`http://localhost/api/pool-daily-apr?poolId=${METEORA_SPCX}`));
    expect(await anonymous.text()).toBe(await response.text());
  });

  it("a short window on the Raydium in-memory fast path keeps the same one-hour CDN headers", async () => {
    store.enabled = false;
    vi.stubGlobal("fetch", vi.fn(raydiumFixtures));
    const { GET } = await import("./route");
    const { getCachedPoolDailyApr } = await import("@/lib/pool-daily-apr");
    const fresh = await GET(new Request(`http://localhost/api/pool-daily-apr?poolId=${RAYDIUM_POOL}`));
    expect(getCachedPoolDailyApr(RAYDIUM_POOL)).not.toBeNull(); // the next answer comes from memory
    const cached = await GET(new Request(`http://localhost/api/pool-daily-apr?poolId=${RAYDIUM_POOL}`));
    for (const response of [fresh, cached]) {
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("public, max-age=0, must-revalidate");
      expect(response.headers.get("cdn-cache-control")).toBe("public, s-maxage=3600, stale-while-revalidate=86400");
      expect(response.headers.get("vercel-cdn-cache-control")).toBe("public, s-maxage=3600, stale-while-revalidate=86400");
    }
  });

  it("a short window (3 complete days) is a 200 kept for an hour at the CDN, like a full week", async () => {
    const { GET } = await import("./route");
    const response = await GET(new Request(`http://localhost/api/pool-daily-apr?poolId=${METEORA_TSLA}`));
    expect(response.status).toBe(200);
    expect((await response.json()).points).toHaveLength(3);
    const headers = (r: Response) => [r.headers.get("cache-control"), r.headers.get("cdn-cache-control"), r.headers.get("vercel-cdn-cache-control")];
    expect(headers(response)).toEqual(["public, max-age=0, must-revalidate", "public, s-maxage=3600, stale-while-revalidate=86400", "public, s-maxage=3600, stale-while-revalidate=86400"]);
    const again = await GET(new Request(`http://localhost/api/pool-daily-apr?poolId=${METEORA_TSLA}`));
    expect(headers(again)).toEqual(["public, max-age=0, must-revalidate", "public, s-maxage=3600, stale-while-revalidate=86400", "public, s-maxage=3600, stale-while-revalidate=86400"]);
  });

  it("an upstream 429 is an error no CDN keeps (SP-2)", async () => {
    // Meteora's datapi rate-limits; nothing else answers (GeckoTerminal is never asked, so its back-off stays clear).
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => (String(input instanceof Request ? input.url : input).includes("dlmm.datapi.meteora.ag")
      ? new Response("too many requests", { status: 429 }) : new Response("not found", { status: 404 }))));
    const { GET } = await import("./route");
    const response = await GET(new Request(`http://localhost/api/pool-daily-apr?poolId=${METEORA_SPCX}`));
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("cdn-cache-control")).toBeNull();
    expect(response.headers.get("vercel-cdn-cache-control")).toBeNull();
  });

  it("a degraded answer (stored daily TVL unreadable) is a 200 kept one minute at the CDN and never in unstable_cache", async () => {
    // SPCX: 90 days of data, so only the degraded rule decides (a thin series is never CDN-cached, below).
    store.tvlFail = true;
    const { GET } = await import("./route");
    const degraded = await GET(new Request(`http://localhost/api/pool-daily-apr?poolId=${METEORA_SPCX}`));
    expect(degraded.status).toBe(200);
    const body = await degraded.json();
    expect(body.degraded).toBe("the stored daily TVL could not be read");
    expect(body.points.every((point: { tvlUsd: number | null }) => point.tvlUsd === DATAPI_POOL_SPCX.tvl)).toBe(true);
    expect(degraded.headers.get("cdn-cache-control")).toBe("public, s-maxage=60");
    expect(degraded.headers.get("vercel-cdn-cache-control")).toBe("public, s-maxage=60");
    expect(nextCache.size).toBe(0);

    // Store back after the loader's one-minute reuse: the full answer, cached as before.
    vi.setSystemTime((RECORDED_AT + 61) * 1000);
    store.tvlFail = false;
    const full = await GET(new Request(`http://localhost/api/pool-daily-apr?poolId=${METEORA_SPCX}`));
    expect((await full.json()).degraded).toBeUndefined();
    expect(full.headers.get("cdn-cache-control")).toBe("public, s-maxage=3600, stale-while-revalidate=86400");
    expect(nextCache.size).toBe(1);
  });

  it("a datapi outage is an uncached 502, not a Raydium series", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("bad gateway", { status: 502 })));
    const { GET } = await import("./route");
    const response = await GET(new Request(`http://localhost/api/pool-daily-apr?poolId=${METEORA_TSLA}`));
    expect(response.status).toBe(502);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect((await response.json()).error).toMatch(/Meteora datapi did not answer for this pool \(pool: Upstream request failed \(502\)/);
  });
});

/**
 * A pool list outage must not turn a listed Meteora pool into a Raydium pool: the Raydium loader finds no pool at that
 * address (`data: [null]`, what Raydium answers for 8k2c), so the route answers the store's 502, uncached, and nothing
 * lands in the Raydium in-memory cache that the route checks before the registry.
 */
describe("GET /api/pool-daily-apr (pool not on Raydium)", () => {
  const raydiumWithoutPool = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.includes("/pools/info/ids")) return json({ success: true, data: [null] });
    if (url.includes("/pools/line/liquidity")) return json({ success: false, msg: "pool not found" });
    if (url.includes("dlmm.datapi.meteora.ag")) {
      const address = new URL(url).pathname.split("/")[2];
      if (address !== METEORA_TSLA) return new Response("not found", { status: 404 });
      return json(url.includes("/volume/") ? DATAPI_VOLUME_TSLA_TSLAX : DATAPI_POOL_TSLA_TSLAX);
    }
    return new Response("not found", { status: 404 });
  });
  beforeEach(() => {
    vi.setSystemTime(RECORDED_AT * 1000);
    vi.stubGlobal("fetch", raydiumWithoutPool);
  });

  it("feed-listed Meteora pool with the store failing: 502 no-store, not a Raydium-shaped 200, nothing cached", async () => {
    Object.assign(store, { enabled: true, fail: true });
    const { GET } = await import("./route");
    const { getCachedPoolDailyApr } = await import("@/lib/pool-daily-apr");
    const response = await GET(new Request(`http://localhost/api/pool-daily-apr?poolId=${METEORA_TSLA}`));
    expect(response.status).toBe(502);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("cdn-cache-control")).toBeNull();
    const body = await response.json();
    expect(body.error).toMatch(/Meteora pool list could not be read/);
    expect(body).not.toHaveProperty("points");
    expect(body).not.toHaveProperty("assumptions");
    expect(getCachedPoolDailyApr(METEORA_TSLA)).toBeNull();

    // Store back: the same pool gets its Meteora series at once (no stale Raydium entry in front of the registry).
    store.fail = false;
    const recovered = await GET(new Request(`http://localhost/api/pool-daily-apr?poolId=${METEORA_TSLA}`));
    expect(recovered.status).toBe(200);
    expect((await recovered.json()).assumptions).toMatch(/Other days use today's TVL/);
    expect(getCachedPoolDailyApr(METEORA_TSLA)).toBeNull();
  });

  it("store down, Raydium pool info 502, GeckoTerminal fine: the store's 502, no-store, neither cache written", async () => {
    Object.assign(store, { enabled: true, fail: true });
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.includes("/pools/info/ids")) return new Response("bad gateway", { status: 502 });
      if (url.includes("/pools/line/liquidity")) return json({ success: false, msg: "pool not found" });
      if (url.includes("geckoterminal.com")) return json({ data: { attributes: { ohlcv_list: [[D3, 1, 1, 1, 1, 12_000], [D2, 1, 1, 1, 1, 87_654.32]] } } });
      return new Response("not found", { status: 404 });
    });
    vi.stubGlobal("fetch", fetcher);
    const { GET } = await import("./route");
    const { getCachedPoolDailyApr } = await import("@/lib/pool-daily-apr");
    const response = await GET(new Request(`http://localhost/api/pool-daily-apr?poolId=${METEORA_TSLA}`));
    expect(fetcher.mock.calls.some(([input]) => String(input).includes("geckoterminal.com"))).toBe(true);
    expect(response.status).toBe(502);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("cdn-cache-control")).toBeNull();
    expect(response.headers.get("vercel-cdn-cache-control")).toBeNull();
    const body = await response.json();
    expect(body.error).toMatch(/Meteora pool list could not be read/);
    expect(body).not.toHaveProperty("points");
    expect(getCachedPoolDailyApr(METEORA_TSLA)).toBeNull();
    expect(nextCache.size).toBe(0);
  });

  it("an address no DEX lists and Raydium does not have: 404 no-store, nothing cached", async () => {
    const { GET } = await import("./route");
    const { getCachedPoolDailyApr } = await import("@/lib/pool-daily-apr");
    const unknown = "Unk1111111111111111111111111111111111111111";
    const response = await GET(new Request(`http://localhost/api/pool-daily-apr?poolId=${unknown}`));
    expect(response.status).toBe(404);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect((await response.json()).error).toBe("No supported pool has that address.");
    expect(getCachedPoolDailyApr(unknown)).toBeNull();
  });
});

describe("tooLittleData (CDN five-minute cache)", () => {
  const fetchedAt = new Date(NOW_MS).toISOString();
  it("is true only when there is no complete day to project from", async () => {
    const { tooLittleData } = await import("@/lib/pool-daily-apr-cache");
    expect(tooLittleData({ points: [], fetchedAt })).toBe(true);
    expect(tooLittleData({
      points: [{ time: D1, date: "2026-10-07", aprPct: null, volumeUsd: null, tvlUsd: 1 }],
      fetchedAt,
    })).toBe(true);
    expect(tooLittleData({
      points: [{ time: D1, date: "2026-10-07", aprPct: 3.1, volumeUsd: 1, tvlUsd: 1 }],
      fetchedAt,
    })).toBe(false);
  });
});
