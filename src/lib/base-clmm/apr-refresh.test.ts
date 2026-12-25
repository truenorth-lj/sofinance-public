import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { basePoolById } from "@sofinance/engine/protocols/base-cl";
import { publishedFromDays, refreshBasePoolApr } from "./apr-refresh";
import { readBasePoolApr, saveBasePoolApr } from "./apr-store";
import { isShortAprWindow } from "@/lib/min-data-days";
import { ThrottleGate } from "@/lib/range-apr/throttle-gate";
import { resetLiveBaseMarketsForTests } from "./live";
import { setBasePoolStateReader } from "./pool-state";
import { setBasePoolFeeReader, resetBasePoolFeesForTests } from "./fee";
import { setBasePoolLiquidityReader, resetBasePoolLiquidityForTests } from "./liquidity";
import { baseRangeApr } from "./range-apr";
import { resetBaseHourlyHistoryForTests } from "./history";
import { buildLiquidityBins } from "@/lib/range-apr/liquidity-bins";

const pool = basePoolById("0xa44d3bb767d953711ea4bce8c0f01f4d7d299af6")!;
const dayOne = Date.parse("2026-01-01T12:00:00Z");
const dayTwo = Date.parse("2026-01-02T12:00:00Z");
const jan1 = Date.parse("2026-01-01T00:00:00Z") / 1000;

function response(body: unknown, status = 200): Response {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as Response;
}

function marketFetcher(volumeTime: number): typeof fetch {
  return (async (url: string) => {
    if (url.includes("/multi/")) {
      return response({
        data: [{
          id: `base_${pool.poolId}`,
          attributes: {
            address: pool.poolId, reserve_in_usd: "1000000", volume_usd: { h24: "1000" },
            base_token_price_usd: "48586", quote_token_price_usd: "48510",
          },
          relationships: {
            base_token: { data: { id: `base_${pool.token0.address.toLowerCase()}` } },
            quote_token: { data: { id: `base_${pool.token1.address.toLowerCase()}` } },
          },
        }],
      });
    }
    if (url.includes("ohlcv")) return response({ data: { attributes: { ohlcv_list: [[volumeTime, 1, 1, 1, 1, 500]] } } });
    throw new Error(url);
  }) as typeof fetch;
}

beforeEach(() => {
  vi.unstubAllEnvs();
  vi.stubEnv("SOFINANCE_RWA_DATABASE_URL", "");
  vi.stubEnv("DATABASE_URL", "");
  resetLiveBaseMarketsForTests();
  resetBasePoolFeesForTests();
  resetBasePoolLiquidityForTests();
  resetBaseHourlyHistoryForTests();
  setBasePoolStateReader(async (item) => ({ tick: item.tickCurrent, sqrtPriceX96: item.sqrtPriceX96 }));
  setBasePoolFeeReader(async (item) => ({
    feePips: item.feePips, feeBps: item.feePips / 100, source: "live", delayed: false,
    unstakedFeePips: item.adaptiveFee ? 0 : null, lpFeeFraction: 1,
  }));
  setBasePoolLiquidityReader(async (item, tickCurrent) => {
    const halfWindowBins = 50;
    const poolLiquidity = 10n ** 18n;
    return {
      tickCurrent, poolLiquidity, halfWindowBins,
      bins: buildLiquidityBins({
        tickCurrent, tickSpacing: item.tickSpacing, poolLiquidity, liquidityNet: new Map(), halfWindowBins,
      }),
    };
  });
});

describe("Base APR refresh", () => {
  it("persists a complete day's APR and does not copy it into the 7d or 30d window", async () => {
    expect(await refreshBasePoolApr(pool, dayOne, marketFetcher(jan1))).toEqual({ outcome: "fresh", issue: null });
    resetLiveBaseMarketsForTests();
    expect(await refreshBasePoolApr(pool, dayTwo, marketFetcher(jan1))).toEqual({ outcome: "fresh", issue: null });
    const saved = await readBasePoolApr(pool.poolId);
    expect(saved?.fetchedAt).toBe(new Date(dayTwo).toISOString());
    expect(saved?.price0Usd).toBe(48586);
    expect(saved?.price1Usd).toBe(48510);
    const published = publishedFromDays(saved?.days ?? [], dayTwo);
    expect(published.dayFeeApr).toEqual(expect.any(Number));
    expect(published.dayFeeApr).toBeGreaterThan(0);
    expect(published.weekFeeApr).toBeNull();
    expect(published.monthFeeApr).toBeNull();
  });

  it("lets the cron's own TVL replace a backfilled one for today and keeps backfilled past days", async () => {
    const dec31 = jan1 - 86_400;
    const tag = "backfill:rpc-archive-v1";
    await saveBasePoolApr({
      poolId: pool.poolId, fetchedAt: "2025-12-31T23:00:00.000Z", tvlUsd: 1, volume24hUsd: 1, price0Usd: null, price1Usd: null,
      tick: pool.tickCurrent, sqrtPriceX96: pool.sqrtPriceX96.toString(),
      days: [
        { time: dec31, volumeUsd: 100, tvlUsd: 2_000_000, aprPct: 0.1, tvlSource: tag },
        { time: jan1, volumeUsd: 100, tvlUsd: 1_234_567, aprPct: 0.1, tvlSource: tag },
      ],
    });
    resetLiveBaseMarketsForTests();
    expect(await refreshBasePoolApr(pool, dayOne, marketFetcher(jan1))).toEqual({ outcome: "fresh", issue: null });
    const saved = await readBasePoolApr(pool.poolId);
    const past = saved?.days.find((day) => day.time === dec31);
    const today = saved?.days.find((day) => day.time === jan1);
    expect(past).toMatchObject({ tvlUsd: 2_000_000, tvlSource: tag });
    expect(today?.tvlUsd).toBe(1_000_000);
    expect(today).not.toHaveProperty("tvlSource");
  });

  it("does not stamp a failed fetch as fresh", async () => {
    await refreshBasePoolApr(pool, dayTwo, marketFetcher(jan1));
    const saved = await readBasePoolApr(pool.poolId);
    resetLiveBaseMarketsForTests();
    const failed = await refreshBasePoolApr(pool, dayTwo + 31 * 60_000, (async () => { throw new Error("down"); }) as typeof fetch);
    expect(failed.outcome).toBe("error");
    expect((await readBasePoolApr(pool.poolId))?.fetchedAt).toBe(saved?.fetchedAt);
  });

  it("withholds the 7d range APR until seven complete UTC days exist", async () => {
    vi.stubGlobal("fetch", (async () => { throw new Error("down"); }) as typeof fetch);
    const day = (index: number) => Date.parse("2026-01-01T00:00:00Z") / 1000 + index * 86_400;
    const days = (count: number) => Array.from({ length: count }, (_, index) => ({
      time: day(index), volumeUsd: 1000, tvlUsd: 1_000_000, aprPct: 1,
    }));
    const record = {
      poolId: pool.poolId, fetchedAt: "2026-01-08T00:00:00.000Z", tvlUsd: 1_000_000, volume24hUsd: 1000,
      price0Usd: 48586, price1Usd: 48510, tick: pool.tickCurrent, sqrtPriceX96: pool.sqrtPriceX96.toString(),
    };
    await saveBasePoolApr({ ...record, days: days(6) });
    expect(await baseRangeApr(pool.venue, pool.poolId, Date.parse("2026-01-08T12:00:00Z"))).toBeNull();
    await saveBasePoolApr({ ...record, days: days(7) });
    const ready = await baseRangeApr(pool.venue, pool.poolId, Date.parse("2026-01-09T12:00:00Z"));
    expect(ready?.sample.days).toBe(7);
    expect(ready && isShortAprWindow(ready.sample.days)).toBe(false);
    expect(ready?.model.bins.length).toBeGreaterThan(0);
    expect(ready?.model.bins.every((bin) => bin.liquidity > 0)).toBe(true);
    expect(ready?.presets.every((preset) => preset.estimate.status === "ok" || preset.estimate.status === "unavailable")).toBe(true);
  });

  it("returns unavailable range estimates when on-chain liquidity cannot be read", async () => {
    const day = (index: number) => Date.parse("2026-01-01T00:00:00Z") / 1000 + index * 86_400;
    await saveBasePoolApr({
      poolId: pool.poolId, fetchedAt: "2026-01-08T00:00:00.000Z", tvlUsd: 1_000_000, volume24hUsd: 1000,
      price0Usd: 48586, price1Usd: 48510, tick: pool.tickCurrent, sqrtPriceX96: pool.sqrtPriceX96.toString(),
      days: Array.from({ length: 7 }, (_, index) => ({
        time: day(index), volumeUsd: 1000, tvlUsd: 1_000_000, aprPct: 1,
      })),
    });
    setBasePoolLiquidityReader(async () => { throw new Error("rpc down"); });
    const payload = await baseRangeApr(pool.venue, pool.poolId, Date.parse("2026-01-09T12:00:00Z"));
    expect(payload?.presets.every((preset) => preset.estimate.status === "unavailable")).toBe(true);
    expect(payload?.model.bins).toEqual([]);
    expect(payload?.sample.issues).toContain("On-chain tick liquidity unavailable");
  });

  it("does not persist when daily candles fail", async () => {
    const before = (await readBasePoolApr(pool.poolId))?.fetchedAt ?? null;
    const failed = await refreshBasePoolApr(pool, dayOne, (async (url: string) => {
      if (String(url).includes("ohlcv")) return response({}, 500);
      return marketFetcher(jan1)(url);
    }) as typeof fetch);
    expect(failed.outcome).toBe("error");
    expect(failed.issue).toContain("HTTP 500");
    expect((await readBasePoolApr(pool.poolId))?.fetchedAt ?? null).toBe(before);
  });

  it("reports a gated 429 as throttled and writes nothing", async () => {
    const before = (await readBasePoolApr(pool.poolId))?.fetchedAt ?? null;
    const gate = new ThrottleGate({ minSpacingMs: 0, now: () => dayOne, sleep: async () => undefined });
    const failed = await refreshBasePoolApr(pool, dayOne, (async () => response({}, 429)) as typeof fetch, { gate });
    expect(failed).toEqual({ outcome: "throttled", issue: `${pool.labelA}/${pool.labelB}: GeckoTerminal throttled` });
    expect((await readBasePoolApr(pool.poolId))?.fetchedAt ?? null).toBe(before);
    expect(gate.hit429).toBe(true);
  });

  it("does not report fresh when the store rejects the write", async () => {
    expect(await refreshBasePoolApr(pool, dayOne, marketFetcher(jan1))).toEqual({ outcome: "fresh", issue: null });
    const saved = await readBasePoolApr(pool.poolId);
    vi.stubEnv("SOFINANCE_RWA_STORE_MODE", "nope");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    resetLiveBaseMarketsForTests();
    const failed = await refreshBasePoolApr(pool, dayTwo, marketFetcher(jan1));
    expect(failed.outcome).toBe("error");
    expect(failed.issue).toContain("Invalid RWA store mode");
    expect((await readBasePoolApr(pool.poolId))?.fetchedAt).toBe(saved?.fetchedAt);
    const text = warn.mock.calls.map((call) => String(call[0])).join("\n");
    expect(text).toContain("base-pool-apr-store ");
    expect(text).toContain('"event":"base-pool-apr-store"');
    expect(text).toContain('"op":"save"');
    expect(text).not.toMatch(/0x[a-fA-F0-9]{6,}/);
  });

  it("returns no range APR when live data and saved history are both missing", async () => {
    vi.stubGlobal("fetch", (async () => { throw new Error("down"); }) as typeof fetch);
    expect(await baseRangeApr("uniswap-v3-base", "0xd56da2b74ba826f19015e6b7dd9dae1903e85da1")).toBeNull();
  });
});
