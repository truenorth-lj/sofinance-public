import { afterEach, describe, expect, it, vi } from "vitest";
import { loadHourlyClosesClient } from "./hourly-closes-client";

afterEach(() => vi.unstubAllGlobals());

describe("loadHourlyClosesClient", () => {
  it("reads the cached route once per pool however many positions ask, and drops bad closes", async () => {
    const fetchMock = vi.fn((url: string) => Promise.resolve(url ? Response.json({ closes: [{ time: 1, close: 1.01 }, { time: 2, close: 0 }] }) : new Response(null, { status: 500 })));
    vi.stubGlobal("fetch", fetchMock);
    const [first, second] = await Promise.all([
      loadHourlyClosesClient("PoolOnce", "MintA", "MintB"),
      loadHourlyClosesClient("PoolOnce", "MintA", "MintB"),
    ]);
    expect(first).toEqual([{ time: 1, close: 1.01 }]);
    expect(second).toEqual(first);
    await loadHourlyClosesClient("PoolOnce", "MintA", "MintB");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]![0])).toBe("/api/pool-hourly-closes?poolId=PoolOnce&mintA=MintA&mintB=MintB");
  });

  it("rejects when the route has no prices, so the hint falls back to the market price", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 503 })));
    await expect(loadHourlyClosesClient("PoolDown", "MintA", "MintB")).rejects.toThrow();
  });
});
