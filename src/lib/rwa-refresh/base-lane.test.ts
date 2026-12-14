import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const refreshBase = vi.hoisted(() => vi.fn(async (...args: unknown[]): Promise<{ outcome: "fresh" | "error" | "throttled"; issue: string | null }> => {
  void args;
  return { outcome: "fresh", issue: null };
}));
const readSaved = vi.hoisted(() => vi.fn(async (poolId: string): Promise<{ fetchedAt: string } | null> => {
  void poolId;
  return null;
}));
vi.mock("@/lib/base-clmm/apr-refresh", () => ({
  refreshBasePoolApr: (...args: unknown[]) => refreshBase(...args),
}));
vi.mock("@/lib/base-clmm/apr-store", () => ({
  readBasePoolApr: (poolId: string) => readSaved(poolId),
}));

import { BASE_POOLS } from "@sofinance/engine/protocols/base-cl";
import { ThrottleGate } from "@/lib/range-apr/throttle-gate";
import type { Lease, RwaStore } from "@/lib/rwa-store-types";
import { APR_SAVE_RESERVE_MS } from "./queue-policy";
import { BASE_APR_POOL_MAX_MS, logBaseAprPass, refreshBaseAprLane } from "./base-lane";

const now = Date.parse("2026-12-14T00:15:00Z");
const store = { request: vi.fn(async () => null) } as unknown as RwaStore;
const lease = { job: "rwa-apr-refresh", owner: "test", epoch: 1 } satisfies Lease;
const fetcher = vi.fn() as unknown as typeof fetch;
const signal = new AbortController().signal;

function input(extra: { jobDeadline?: number; gate?: ThrottleGate; limit?: number; skip?: ReadonlySet<string>; clock?: () => number } = {}) {
  return {
    store, lease, fetcher, clock: extra.clock ?? (() => now), signal: extra.gate ? signal : signal,
    gate: extra.gate ?? new ThrottleGate({ minSpacingMs: 0, now: () => now, sleep: async () => undefined }),
    jobDeadline: extra.jobDeadline ?? now + 200_000,
    limit: extra.limit ?? BASE_POOLS.length,
    skip: extra.skip,
  };
}

afterEach(() => {
  refreshBase.mockReset();
  refreshBase.mockResolvedValue({ outcome: "fresh", issue: null });
  readSaved.mockReset();
  readSaved.mockResolvedValue(null);
  vi.restoreAllMocks();
});

describe("Base APR lane", () => {
  it("refreshes the never-fetched pool before a recent one, and only up to the limit", async () => {
    const target = BASE_POOLS[4]!;
    readSaved.mockImplementation(async (poolId: string) =>
      poolId === target.poolId ? null : { fetchedAt: new Date(now).toISOString() });
    const pass = await refreshBaseAprLane(input({ limit: 1 }));
    expect(refreshBase).toHaveBeenCalledTimes(1);
    expect(refreshBase.mock.calls[0]?.[0] as { poolId: string }).toMatchObject({ poolId: target.poolId });
    expect(pass.processed).toBe(1);
    expect(pass.classified).toHaveLength(1);
    const logged = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const stats = logBaseAprPass(pass.classified);
    expect(stats).toMatchObject({ pools: 9, done: 1, failed: 0, deferred: 8, stoppedBy: null });
    const lines = logged.mock.calls.map((call) => {
      const text = String(call[0]);
      expect(text.startsWith("base-pool-apr ")).toBe(true);
      return JSON.parse(text.slice("base-pool-apr ".length)) as { event: string; status: string; reason: string | null; pair: string };
    });
    expect(lines).toHaveLength(9);
    expect(lines.filter((line) => line.reason === "rotation")).toHaveLength(8);
    expect(lines.every((line) => line.event === "base-pool-apr" && !line.pair.includes("0x"))).toBe(true);
  });

  it("defers every pool when the deadline cannot hold one, and logs the reason without fetching", async () => {
    const pass = await refreshBaseAprLane(input({ jobDeadline: now + BASE_APR_POOL_MAX_MS + APR_SAVE_RESERVE_MS - 1 }));
    expect(refreshBase).not.toHaveBeenCalled();
    expect(pass.stoppedBy).toBe("time");
    expect(pass.classified).toHaveLength(BASE_POOLS.length);
    const logged = vi.spyOn(console, "info").mockImplementation(() => undefined);
    expect(logBaseAprPass(pass.classified).stoppedBy).toBe("time");
    const text = logged.mock.calls.map((call) => String(call[0])).join("\n");
    expect(text).toContain('"status":"deferred"');
    expect(text).toContain('"reason":"time"');
    expect(text).not.toMatch(/0x[a-fA-F0-9]{6,}/);
    expect(text).not.toMatch(/https?:\/\//);
  });

  it("stops on a GeckoTerminal 429 without another fetch", async () => {
    const gate = new ThrottleGate({ minSpacingMs: 0, now: () => now, sleep: async () => undefined, stickyBlock: true });
    gate.block();
    const pass = await refreshBaseAprLane(input({ gate }));
    expect(refreshBase).not.toHaveBeenCalled();
    expect(pass.stoppedBy).toBe("throttled");
    expect(pass.classified.every((line) => line.status === "deferred" && line.reason === "throttled")).toBe(true);
  });

  it("a later pass skips pools the first pass already classified", async () => {
    const first = await refreshBaseAprLane(input({ limit: 1 }));
    const skip = new Set(first.classified.map((line) => line.poolId));
    await refreshBaseAprLane(input({ limit: BASE_POOLS.length, skip }));
    expect(refreshBase).toHaveBeenCalledTimes(BASE_POOLS.length);
    const ids = refreshBase.mock.calls.map((call) => (call[0] as { poolId: string }).poolId);
    expect(new Set(ids).size).toBe(BASE_POOLS.length);
  });

  it("logs a failed pool without the upstream URL or a hex address", async () => {
    refreshBase.mockResolvedValue({
      outcome: "error",
      issue: "LBTC/cbBTC: candles failed https://api.geckoterminal.com/api/v2/networks/base/pools/0xa44d3bb767d953711ea4bce8c0f01f4d7d299af6 wallet 0x1111111111111111111111111111111111111111",
    });
    const pass = await refreshBaseAprLane(input({ limit: 1, jobDeadline: now + BASE_APR_POOL_MAX_MS + APR_SAVE_RESERVE_MS }));
    expect(pass.issues).toHaveLength(1);
    expect(pass.issues[0]).not.toMatch(/0x[a-fA-F0-9]{6,}/);
    expect(pass.issues[0]).not.toMatch(/https?:\/\//);
    expect(pass.issues[0]).toContain("[redacted-url]");
    expect(pass.issues[0]).toContain("[redacted-address]");
    const logged = vi.spyOn(console, "info").mockImplementation(() => undefined);
    logBaseAprPass(pass.classified);
    const text = logged.mock.calls.map((call) => String(call[0])).join("\n");
    expect(text).toContain('"status":"failed"');
    expect(text).not.toMatch(/0x[a-fA-F0-9]{6,}/);
    expect(text).not.toContain("geckoterminal.com");
  });
});
