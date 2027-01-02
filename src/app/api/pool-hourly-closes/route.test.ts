import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const loadHourlyCloses = vi.hoisted(() => vi.fn());
const isKnownPool = vi.hoisted(() => vi.fn(async (poolId: string) => poolId === "7u3Sxhz2dpBTk7P9fgsnTeHA1rv2Es5R5rewaW7iNJnN"));
vi.mock("@/lib/pool-metrics/hourly-closes.server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/pool-metrics/hourly-closes.server")>()),
  loadHourlyCloses,
}));
vi.mock("@/lib/dex", () => ({ isKnownPool }));

import { GET } from "./route";

const POOL = "7u3Sxhz2dpBTk7P9fgsnTeHA1rv2Es5R5rewaW7iNJnN";
const MINT_A = "SPCXxcqXj6e5dJDVNovHN8744zkbhM2bYudU45BimGb";
const MINT_B = "Xs3oZwbHvqis4NYcf4YKWmEia2eC84wSiVrcYcTqpH8";

beforeEach(() => {
  loadHourlyCloses.mockReset();
  isKnownPool.mockClear();
});

describe("GET /api/pool-hourly-closes", () => {
  it("requires a pool and both mints", async () => {
    const response = await GET(new Request("http://localhost/api/pool-hourly-closes?poolId=short"));
    expect(response.status).toBe(400);
    expect(loadHourlyCloses).not.toHaveBeenCalled();
  });

  it("404s an unknown pool and does not load closes", async () => {
    const unknown = "11111111111111111111111111111111";
    const response = await GET(new Request(`http://localhost/api/pool-hourly-closes?poolId=${unknown}&mintA=${MINT_A}&mintB=${MINT_B}`));
    expect(response.status).toBe(404);
    expect(loadHourlyCloses).not.toHaveBeenCalled();
    expect(response.headers.get("Cache-Control")).toContain("no-store");
  });

  it("returns the cached closes", async () => {
    loadHourlyCloses.mockResolvedValue({ closes: [{ time: 1, close: 1 }], fetchedAt: "2026-12-07T00:00:00.000Z" });
    const response = await GET(new Request(`http://localhost/api/pool-hourly-closes?poolId=${POOL}&mintA=${MINT_A}&mintB=${MINT_B}`));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ closes: [{ time: 1, close: 1 }], fetchedAt: "2026-12-07T00:00:00.000Z" });
    expect(response.headers.get("CDN-Cache-Control")).toContain("s-maxage=1800");
  });

  it("returns stale closes with a short cache when the loader marks them delayed", async () => {
    loadHourlyCloses.mockResolvedValue({ closes: [{ time: 1, close: 1 }], fetchedAt: "2026-12-07T00:00:00.000Z", stale: true });
    const response = await GET(new Request(`http://localhost/api/pool-hourly-closes?poolId=${POOL}&mintA=${MINT_A}&mintB=${MINT_B}`));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ stale: true, closes: [{ time: 1, close: 1 }] });
    expect(response.headers.get("CDN-Cache-Control")).toBe("public, s-maxage=15");
  });

  it("returns a degraded empty series with a short cache when nothing is cached", async () => {
    loadHourlyCloses.mockResolvedValue({ closes: [], fetchedAt: "2026-12-07T00:00:00.000Z", stale: true, degraded: true });
    const response = await GET(new Request(`http://localhost/api/pool-hourly-closes?poolId=${POOL}&mintA=${MINT_A}&mintB=${MINT_B}`));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ closes: [], stale: true, degraded: true });
    expect(response.headers.get("CDN-Cache-Control")).toBe("public, s-maxage=15");
  });
});
