import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import { ThrottleGate } from "../range-apr/throttle-gate";
import { clearHourlyClosesCache, loadHourlyCloses } from "./hourly-closes.server";

const POOL = "7u3Sxhz2dpBTk7P9fgsnTeHA1rv2Es5R5rewaW7iNJnN";
const MINT_A = "SPCXxcqXj6e5dJDVNovHN8744zkbhM2bYudU45BimGb";
const MINT_B = "Xs3oZwbHvqis4NYcf4YKWmEia2eC84wSiVrcYcTqpH8";

function body(closes: number[]) {
  return {
    data: { attributes: { ohlcv_list: closes.map((close, index) => [1_700_000_000 + index * 3_600, close, close, close, close, 1]) } },
    meta: { base: { address: MINT_A }, quote: { address: MINT_B } },
  };
}

afterEach(() => clearHourlyClosesCache());

describe("loadHourlyCloses", () => {
  it("reads hourly token candles through the shared gate and reuses the cache", async () => {
    const urls: string[] = [];
    const gate = new ThrottleGate({ minSpacingMs: 0 });
    const fetcher = (async (url: string) => {
      urls.push(String(url));
      return new Response(JSON.stringify(body([1, 1.01, 0.99])), { status: 200 });
    }) as typeof fetch;
    const first = await loadHourlyCloses({ poolId: POOL, mintA: MINT_A, mintB: MINT_B, fetcher, gate });
    const second = await loadHourlyCloses({ poolId: POOL, mintA: MINT_A, mintB: MINT_B, fetcher, gate });
    expect(urls).toHaveLength(1);
    expect(urls[0]).toContain("/ohlcv/hour");
    expect(urls[0]).toContain("currency=token");
    expect(urls[0]).toContain("limit=1000");
    expect(first.closes.map((candle) => candle.close)).toEqual([1, 1.01, 0.99]);
    expect(second.closes).toEqual(first.closes);
  });

  it("cools the gate down on a 429 and serves a degraded empty series when nothing is cached", async () => {
    let calls = 0;
    const gate = new ThrottleGate({ minSpacingMs: 0 });
    const fetcher = (async () => {
      calls += 1;
      return new Response("{}", { status: 429, headers: { "retry-after": "2" } });
    }) as typeof fetch;
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      const first = await loadHourlyCloses({ poolId: POOL, mintA: MINT_A, mintB: MINT_B, fetcher, gate });
      const second = await loadHourlyCloses({ poolId: POOL, mintA: MINT_A, mintB: MINT_B, fetcher, gate });
      expect(first).toMatchObject({ closes: [], stale: true, degraded: true });
      expect(second.closes).toEqual([]);
      expect(calls).toBe(1);
      expect(gate.hit429).toBe(true);
    } finally {
      vi.restoreAllMocks();
    }
  });

  it("returns last good closes marked stale when a later read is rate-limited", async () => {
    const gate = new ThrottleGate({ minSpacingMs: 0 });
    let status = 200;
    const fetcher = (async () => new Response(JSON.stringify(body([1, 1.01, 0.99])), { status, headers: { "retry-after": "2" } })) as typeof fetch;
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2026-12-07T00:00:00.000Z"));
      const first = await loadHourlyCloses({ poolId: POOL, mintA: MINT_A, mintB: MINT_B, fetcher, gate });
      expect(first.stale).toBeUndefined();
      status = 429;
      vi.setSystemTime(new Date("2026-12-07T00:31:00.000Z"));
      const stale = await loadHourlyCloses({ poolId: POOL, mintA: MINT_A, mintB: MINT_B, fetcher, gate });
      expect(stale.stale).toBe(true);
      expect(stale.closes).toEqual(first.closes);
      expect(stale.fetchedAt).toBe(first.fetchedAt);
    } finally {
      vi.useRealTimers();
      vi.restoreAllMocks();
    }
  });

  it("does not reuse last good closes older than 48 h", async () => {
    const gate = new ThrottleGate({ minSpacingMs: 0 });
    let status = 200;
    const fetcher = (async () => new Response(JSON.stringify(body([1, 1.01])), { status })) as typeof fetch;
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2026-12-07T00:00:00.000Z"));
      await loadHourlyCloses({ poolId: POOL, mintA: MINT_A, mintB: MINT_B, fetcher, gate });
      status = 429;
      vi.setSystemTime(new Date("2026-12-09T01:00:00.000Z"));
      const expired = await loadHourlyCloses({ poolId: POOL, mintA: MINT_A, mintB: MINT_B, fetcher, gate });
      expect(expired).toMatchObject({ closes: [], stale: true, degraded: true });
    } finally {
      vi.useRealTimers();
      vi.restoreAllMocks();
    }
  });
});
