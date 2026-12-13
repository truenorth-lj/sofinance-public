import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { basePoolById } from "@sofinance/engine/protocols/base-cl";
import { publishedFromDays, refreshBasePoolApr } from "./apr-refresh";
import { readBasePoolApr } from "./apr-store";
import { resetLiveBaseMarketsForTests } from "./live";
import { setBasePoolStateReader } from "./pool-state";
import { baseRangeApr } from "./range-apr";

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
  setBasePoolStateReader(async (item) => ({ tick: item.tickCurrent, sqrtPriceX96: item.sqrtPriceX96 }));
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

  it("does not stamp a failed fetch as fresh", async () => {
    await refreshBasePoolApr(pool, dayTwo, marketFetcher(jan1));
    const saved = await readBasePoolApr(pool.poolId);
    resetLiveBaseMarketsForTests();
    const failed = await refreshBasePoolApr(pool, dayTwo + 31 * 60_000, (async () => { throw new Error("down"); }) as typeof fetch);
    expect(failed.outcome).toBe("error");
    expect((await readBasePoolApr(pool.poolId))?.fetchedAt).toBe(saved?.fetchedAt);
  });

  it("returns no range APR when live data and saved history are both missing", async () => {
    vi.stubGlobal("fetch", (async () => { throw new Error("down"); }) as typeof fetch);
    expect(await baseRangeApr("uniswap-v3-base", "0xd56da2b74ba826f19015e6b7dd9dae1903e85da1")).toBeNull();
  });
});
