import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const state = vi.hoisted(() => ({ enabled: true, points: [] as unknown[], request: vi.fn() }));
vi.mock("@/lib/config/rwa-env", () => ({ getRwaConfig: () => ({ enabled: state.enabled }) }));
vi.mock("@/lib/rwa-store", () => ({ getRwaStore: () => ({ request: state.request }) }));

import { storedByrealTvl } from "./tvl.server";

const POOL = "7u3Sxhz2dpBTk7P9fgsnTeHA1rv2Es5R5rewaW7iNJnN";
const point = (date: string, over: Record<string, unknown> = {}) => ({ date, capturedAt: `${date}T02:10:00.000Z`, status: "ok", tvlUsd: 34_000, ...over });

describe("storedByrealTvl", () => {
  beforeEach(() => { state.enabled = true; state.request.mockReset(); state.request.mockImplementation(async () => ({ points: state.points })); });

  it("maps finished ok rows captured on their own UTC day to that day's TVL", async () => {
    state.points = [point("2026-12-04"), point("2026-12-05", { tvlUsd: 35_500 })];
    expect(await storedByrealTvl(POOL, "2026-12-01", "2026-12-06")).toEqual(new Map([["2026-12-04", 34_000], ["2026-12-05", 35_500]]));
    expect(state.request).toHaveBeenCalledWith({ op: "history", poolId: POOL, from: "2026-12-01", to: "2026-12-06" });
  });

  it("leaves out pending or failed rows, rows without TVL (or from an older gateway), and rows captured on another day", async () => {
    state.points = [
      point("2026-12-01", { status: "pending", capturedAt: null }), point("2026-12-02", { status: "failed" }),
      point("2026-12-03", { tvlUsd: null }), point("2026-12-04", { tvlUsd: undefined }), point("2026-12-05", { tvlUsd: 0 }),
      point("2026-12-06", { capturedAt: "2026-12-05T20:00:00.000Z" }),
    ];
    expect((await storedByrealTvl(POOL, "2026-12-01", "2026-12-06")).size).toBe(0);
  });

  it("has none without the store, and lets a store error through so the series can say why", async () => {
    state.enabled = false;
    expect((await storedByrealTvl(POOL, "2026-12-01", "2026-12-06")).size).toBe(0);
    expect(state.request).not.toHaveBeenCalled();
    state.enabled = true;
    state.request.mockRejectedValue(new Error("store down"));
    await expect(storedByrealTvl(POOL, "2026-12-01", "2026-12-06")).rejects.toThrow("store down");
  });
});
