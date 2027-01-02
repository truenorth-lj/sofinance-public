import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({
  unstable_cache: (fn: () => Promise<unknown>) => fn,
}));
vi.mock("next/server", () => ({ after: () => {} }));

const listed = vi.hoisted(() => ({
  result: null as null | Record<string, unknown>,
}));
vi.mock("@/lib/dex", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/dex")>();
  return {
    ...actual,
    dexRegistry: {
      ...actual.dexRegistry,
      poolDailyApr: async () => listed.result,
    },
  };
});

const POOL = "7u3Sxhz2dpBTk7P9fgsnTeHA1rv2Es5R5rewaW7iNJnN";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.parse("2026-12-09T12:00:00.000Z"));
});
afterEach(() => {
  listed.result = null;
  vi.useRealTimers();
});

describe("GET /api/pool-daily-apr stale flag", () => {
  it("keeps the loader's stale: true on a just-fetched degraded empty Byreal answer", async () => {
    listed.result = {
      poolId: POOL,
      label: "Pool fee APR (daily, estimated)",
      assumptions: "x",
      feeRate: null,
      published: { dayFeeApr: null, weekFeeApr: null, monthFeeApr: null },
      points: [],
      sources: [],
      fetchedAt: "2026-12-09T12:00:00.000Z",
      stale: true,
      degraded: "Byreal pool data did not answer; no daily series to serve",
    };
    const { GET } = await import("./route");
    const response = await GET(new Request(`http://localhost/api/pool-daily-apr?poolId=${POOL}`));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.stale).toBe(true);
    expect(body.degraded).toMatch(/no daily series to serve/);
    expect(body.points).toEqual([]);
  });
});
