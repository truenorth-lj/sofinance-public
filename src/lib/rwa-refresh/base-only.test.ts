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
const refreshSolana = vi.hoisted(() => vi.fn());
const prepareRhc = vi.hoisted(() => vi.fn());
vi.mock("@/lib/base-clmm/apr-refresh", () => ({
  refreshBasePoolApr: (...args: unknown[]) => refreshBase(...args),
}));
vi.mock("@/lib/base-clmm/apr-store", () => ({
  readBasePoolApr: (poolId: string) => readSaved(poolId),
}));
vi.mock("./solana-pool", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./solana-pool")>();
  return { ...actual, refreshSolanaPool: (...args: unknown[]) => refreshSolana(...args) };
});
vi.mock("./rhc-lane", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./rhc-lane")>();
  return { ...actual, prepareRhcAprLane: (...args: unknown[]) => prepareRhc(...args) };
});

import { BASE_POOLS } from "@sofinance/engine/protocols/base-cl";
import { createCronGeckoGate } from "@/lib/pool-metrics/gecko";
import type { RwaStore } from "@/lib/rwa-store-types";
import { APR_SAVE_RESERVE_MS } from "./queue-policy";
import { BASE_APR_ONLY_POOLS_PER_RUN, BASE_APR_POOL_MAX_MS } from "./base-lane";
import { refreshBaseAprOnly, runJob } from "./job";

const now = Date.parse("2026-12-14T02:15:00Z");
const hour = 3_600_000;

type StoreCall = { op: string; job?: string; failure?: boolean; outcome?: string };

function harness() {
  const calls: StoreCall[] = [];
  const store = {
    request: vi.fn(async (input: StoreCall) => {
      calls.push({ op: input.op, job: input.job, failure: input.failure, outcome: input.outcome });
      if (input.op === "claim") return { job: input.job, owner: "00000000-0000-4000-8000-000000000001", epoch: 1 };
      return null;
    }),
  } as unknown as RwaStore;
  return { calls, store };
}

function agesOldestFirst() {
  readSaved.mockImplementation(async (poolId: string) => {
    const index = BASE_POOLS.findIndex((pool) => pool.poolId === poolId);
    return { fetchedAt: new Date(now - (BASE_POOLS.length - index) * hour).toISOString() };
  });
}

afterEach(() => {
  refreshBase.mockReset();
  refreshBase.mockResolvedValue({ outcome: "fresh", issue: null });
  readSaved.mockReset();
  readSaved.mockResolvedValue(null);
  refreshSolana.mockReset();
  prepareRhc.mockReset();
  vi.restoreAllMocks();
});

describe("Base-only APR job", () => {
  it("refreshes the three oldest Base pools and does not run the Solana/RHC queue", async () => {
    agesOldestFirst();
    const gate = createCronGeckoGate({ now: () => now, sleep: async () => undefined });
    const { calls, store } = harness();
    const logged = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const result = await refreshBaseAprOnly({
      store, clock: () => now, deadlineMs: now + 200_000, geckoGate: gate,
    });
    expect(result.baseApr).toMatchObject({
      job: "rwa-base-apr-refresh", status: "ok", processed: BASE_APR_ONLY_POOLS_PER_RUN,
      baseQueue: { pools: 9, done: 3, deferred: 6, failed: 0, stoppedBy: null },
    });
    expect(calls.map((call) => call.op)).toEqual(["claim", "renew", "renew", "renew", "finish"]);
    expect(calls[0]?.job).toBe("rwa-base-apr-refresh");
    expect(calls.some((call) => call.job === "rwa-apr-refresh" || call.job === "rwa-discovery")).toBe(false);
    expect(calls.at(-1)).toMatchObject({ op: "finish", outcome: "ok", failure: false });
    expect(refreshSolana).not.toHaveBeenCalled();
    expect(prepareRhc).not.toHaveBeenCalled();
    expect(refreshBase).toHaveBeenCalledTimes(3);
    const refreshed = refreshBase.mock.calls.map((call) => (call[0] as { poolId: string }).poolId);
    expect(refreshed).toEqual(BASE_POOLS.slice(0, 3).map((pool) => pool.poolId));
    for (const call of refreshBase.mock.calls) expect(call[3]).toMatchObject({ gate });
    const lines = logged.mock.calls.map((call) => String(call[0]));
    expect(lines).toHaveLength(9);
    expect(lines.every((line) => line.startsWith("base-pool-apr "))).toBe(true);
    const text = lines.join("\n");
    expect(text).not.toMatch(/0x[a-fA-F0-9]{6,}/);
    expect(text).not.toMatch(/https?:\/\//);
  });

  it("stops on the time guard before the three-pool cap", async () => {
    const { calls, store } = harness();
    const result = await runJob("rwa-base-apr-refresh", {
      store, clock: () => now, deadlineMs: now + BASE_APR_POOL_MAX_MS + APR_SAVE_RESERVE_MS - 1,
      geckoGate: createCronGeckoGate({ now: () => now, sleep: async () => undefined }),
    });
    expect(refreshBase).not.toHaveBeenCalled();
    expect(refreshSolana).not.toHaveBeenCalled();
    expect(prepareRhc).not.toHaveBeenCalled();
    expect(result.baseQueue).toMatchObject({ pools: 9, done: 0, deferred: 9, stoppedBy: "time" });
    expect(calls.map((call) => call.op)).toEqual(["claim", "finish"]);
    expect(calls[0]?.job).toBe("rwa-base-apr-refresh");
  });

  it("counts a Base pool error as partial and not a job failure", async () => {
    agesOldestFirst();
    refreshBase.mockResolvedValue({ outcome: "error", issue: "LBTC/cbBTC: live pool data unavailable" });
    const { calls, store } = harness();
    const logged = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const result = await runJob("rwa-base-apr-refresh", {
      store, clock: () => now, deadlineMs: now + 200_000,
      geckoGate: createCronGeckoGate({ now: () => now, sleep: async () => undefined }),
    });
    expect(result.status).toBe("partial");
    expect(result.baseQueue).toMatchObject({ done: 0, failed: 3, deferred: 6 });
    expect(calls.at(-1)).toMatchObject({ outcome: "partial", failure: false });
    const text = logged.mock.calls.map((call) => String(call[0])).join("\n");
    expect(text).toContain("base-pool-apr ");
    expect(text).toContain('"status":"failed"');
    expect(text).not.toMatch(/0x[a-fA-F0-9]{6,}/);
  });
});
