import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const loadHourlyCloses = vi.hoisted(() => vi.fn());
vi.mock("@/lib/pool-metrics/hourly-closes.server", () => ({ loadHourlyCloses }));

import { GET } from "./route";

const POOL = "7u3Sxhz2dpBTk7P9fgsnTeHA1rv2Es5R5rewaW7iNJnN";
const MINT_A = "SPCXxcqXj6e5dJDVNovHN8744zkbhM2bYudU45BimGb";
const MINT_B = "Xs3oZwbHvqis4NYcf4YKWmEia2eC84wSiVrcYcTqpH8";

beforeEach(() => loadHourlyCloses.mockReset());

describe("GET /api/pool-hourly-closes", () => {
  it("requires a pool and both mints", async () => {
    const response = await GET(new Request("http://localhost/api/pool-hourly-closes?poolId=short"));
    expect(response.status).toBe(400);
    expect(loadHourlyCloses).not.toHaveBeenCalled();
  });

  it("returns the cached closes", async () => {
    loadHourlyCloses.mockResolvedValue({ closes: [{ time: 1, close: 1 }], fetchedAt: "2026-12-07T00:00:00.000Z" });
    const response = await GET(new Request(`http://localhost/api/pool-hourly-closes?poolId=${POOL}&mintA=${MINT_A}&mintB=${MINT_B}`));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ closes: [{ time: 1, close: 1 }], fetchedAt: "2026-12-07T00:00:00.000Z" });
    expect(response.headers.get("CDN-Cache-Control")).toContain("s-maxage=1800");
  });
});
