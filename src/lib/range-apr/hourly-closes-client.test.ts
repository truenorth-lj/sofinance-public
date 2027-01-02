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

  it("keeps stale and degraded from the route so the panel can say temporarily unavailable", async () => {
    const { loadHourlyClosesPayload, hourlyClosesStatusNote } = await import("./hourly-closes-client");
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({
      closes: [], fetchedAt: "2026-10-09T12:00:00.000Z", stale: true, degraded: true,
    })));
    const payload = await loadHourlyClosesPayload("PoolStale", "MintA", "MintB");
    expect(payload).toMatchObject({ closes: [], stale: true, degraded: true, fetchedAt: "2026-10-09T12:00:00.000Z" });
    expect(hourlyClosesStatusNote(payload)).toBe("Hourly prices are temporarily unavailable. Data as of 2026-10-09T12:00:00.000Z.");
  });
});
