// @vitest-environment happy-dom
// The card's Highest range and 7d APR come from the same resolver as the Create position modal's "Best".
import { act, createElement, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OPEN_RANGE_UI_PRESETS } from "@sofinance/engine/open-range-presets";
import { cardPayloadWithAprs } from "@/lib/range-apr/payload.fixture";
import { buildPresetList } from "@/lib/range-apr/preset-list";
import type { UnifiedPool } from "@/lib/unified-pools/model";
import { POOL_NOT_TRACKED_MESSAGE } from "@/lib/range-apr/not-clmm-pool";
import { usePoolsApr7d, type Apr7dState } from "./use-pools-apr7d";

const mocks = vi.hoisted(() => ({ payload: null as unknown, sequence: [] as unknown[], calls: [] as unknown[][], rhcEnabled: true }));
vi.mock("../range-apr/pool-range-apr-client", () => ({ loadPoolRangeApr: async (...args: unknown[]) => {
  mocks.calls.push(args);
  const next = mocks.sequence.length > 0 ? mocks.sequence.shift() : mocks.payload;
  if (next instanceof Error) throw next;
  return next;
} }));

vi.mock("@/lib/protocol-flags", async load => ({ ...await load<typeof import("@/lib/protocol-flags")>(), isRhcApr7dEnabled: () => mocks.rhcEnabled }));

const pool = { key: "solana:p1", chain: "solana", protocol: "raydium-clmm", poolAddress: "p1" } as UnifiedPool;
let out: Record<string, Apr7dState> = {};
function Probe({ onState, pools = [pool], snapshotApr }: { onState: (state: Record<string, Apr7dState>) => void; pools?: UnifiedPool[]; snapshotApr?: Record<string, number> }) {
  const state = usePoolsApr7d(pools, 0, undefined, snapshotApr);
  useEffect(() => { onState(state); }, [state, onState]);
  return null;
}
const keep = (state: Record<string, Apr7dState>) => { out = state; };

let container: HTMLDivElement; let root: Root;
beforeEach(() => { mocks.rhcEnabled = true; vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); container = document.createElement("div"); root = createRoot(container); });
afterEach(async () => { await act(async () => root.unmount()); vi.unstubAllGlobals(); });

async function run(payload: unknown) {
  mocks.payload = payload;
  await act(async () => { root.render(createElement(Probe, { onState: keep })); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 5)); });
  return out[pool.key]!;
}

describe("usePoolsApr7d", () => {
  it("says a pool is not tracked when the server says so, and calls anything else an outage", async () => {
    expect(await run(new Error(POOL_NOT_TRACKED_MESSAGE))).toEqual({ status: "missing", reason: POOL_NOT_TRACKED_MESSAGE });
    await act(async () => root.unmount()); root = createRoot(container);
    expect(await run(new Error("Range APR estimate unavailable"))).toEqual({ status: "missing", reason: "APR data is temporarily unavailable." });
  });

  it("names the same range and APR as the modal's Best, with confidence and freshness", async () => {
    const data = cardPayloadWithAprs({ micro: 3, tight: 4, standard: 61, wide: 5 });
    const snapshotAt = new Date().toISOString();
    const state = await run({ ...data, sample: { ...data.sample, confidence: "low" }, freshness: { snapshotAt, stale: true } });
    const best = buildPresetList(OPEN_RANGE_UI_PRESETS, data).best!;
    expect(state).toMatchObject({ status: "ready", lowConfidence: true, freshness: { snapshotAt, delayed: true },
      rangeLabel: OPEN_RANGE_UI_PRESETS.find((preset) => preset.id === best.id)!.label });
  });

  it("fresh under 26h; 26-48h keeps the number, delayed even if the server said fresh; over 48h it is gone", async () => {
    const data = cardPayloadWithAprs({ micro: 3, tight: 4, standard: 61, wide: 5 });
    const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
    const fresh = await run({ ...data, freshness: { snapshotAt: hoursAgo(20), chainObservedAt: hoursAgo(20), stale: false, lastAttemptStatus: "ok" } });
    expect(fresh).toMatchObject({ status: "ready", freshness: { delayed: false } });
    await act(async () => root.unmount()); root = createRoot(container);
    const old = await run({ ...data, freshness: { snapshotAt: hoursAgo(27), chainObservedAt: hoursAgo(27), stale: false, lastAttemptStatus: "ok" } });
    expect(old).toMatchObject({ status: "ready", aprPct: 61, freshness: { delayed: true } });
    await act(async () => root.unmount()); root = createRoot(container);
    const expired = await run({ ...data, freshness: { snapshotAt: hoursAgo(49), chainObservedAt: hoursAgo(49), stale: false, lastAttemptStatus: "ok" } });
    expect(expired).toMatchObject({ status: "missing", freshness: { delayed: true } });
  });

  it("a failed last refresh still says delayed", async () => {
    const data = cardPayloadWithAprs({ micro: 3, tight: 4, standard: 61, wide: 5 });
    const at = new Date().toISOString();
    expect(await run({ ...data, freshness: { snapshotAt: at, chainObservedAt: at, stale: false, lastAttemptStatus: "error" } }))
      .toMatchObject({ freshness: { delayed: true } });
  });
});

describe("usePoolsApr7d when the live read fails", () => {
  const outage = () => new Error("Byreal range APR is not available for this pool.");
  const settle = async (ms = 0) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
  const mount = async (snapshotApr?: Record<string, number>) => {
    mocks.calls = [];
    await act(async () => { root.render(createElement(Probe, { onState: keep, snapshotApr })); });
    await settle(1);
  };
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); mocks.sequence = []; });

  it("shows the server snapshot's number instead of '—' when the pool has one", async () => {
    mocks.sequence = []; mocks.payload = outage();
    await mount({ [pool.key]: 21.92 });
    expect(out[pool.key]).toMatchObject({ status: "ready", aprPct: 21.92, snapshot: true, rangeLabel: "" });
  });

  it("keeps '—' (a missing estimate, as before) when the snapshot has no number for the pool", async () => {
    mocks.payload = outage();
    await mount({ "solana:other": 5 });
    expect(out[pool.key]).toEqual({ status: "missing", reason: "APR data is temporarily unavailable." });
    await act(async () => root.unmount()); root = createRoot(container);
    await mount();
    expect(out[pool.key]).toMatchObject({ status: "missing" });
  });

  it("retries once after about 10 s and replaces the snapshot number with the live estimate", async () => {
    const live = cardPayloadWithAprs({ micro: 3, tight: 4, standard: 61, wide: 5 });
    mocks.sequence = [outage(), live];
    await mount({ [pool.key]: 21.92 });
    expect(mocks.calls).toHaveLength(1);
    await settle(9_000);
    expect(mocks.calls).toHaveLength(1); // not before the client cache has dropped the remembered failure
    expect(out[pool.key]).toMatchObject({ status: "ready", aprPct: 21.92, snapshot: true });
    await settle(2_000);
    expect(mocks.calls).toHaveLength(2);
    expect(out[pool.key]).toMatchObject({ status: "ready", aprPct: 61 });
    expect(out[pool.key]).not.toHaveProperty("snapshot");
  });

  it("retries only once, however long the outage lasts", async () => {
    mocks.sequence = []; mocks.payload = outage();
    await mount();
    await settle(60_000);
    expect(mocks.calls).toHaveLength(2);
    expect(out[pool.key]).toMatchObject({ status: "missing" });
  });

  it("does not retry a pool the server does not track, and never shows a snapshot number for it", async () => {
    mocks.payload = new Error(POOL_NOT_TRACKED_MESSAGE);
    await mount({ [pool.key]: 21.92 });
    await settle(30_000);
    expect(mocks.calls).toHaveLength(1);
    expect(out[pool.key]).toEqual({ status: "missing", reason: POOL_NOT_TRACKED_MESSAGE });
  });

  it("a retry scheduled for a list that was replaced does not run", async () => {
    mocks.payload = outage();
    await mount();
    await act(async () => root.unmount());
    root = createRoot(container);
    await settle(30_000);
    expect(mocks.calls).toHaveLength(1);
  });
});

describe("usePoolsApr7d RWA-list Meteora pools", () => {
  it("asks for the saved snapshot only for Meteora pools listed by /api/rwa-pairs", async () => {
    mocks.calls = []; mocks.payload = cardPayloadWithAprs({ micro: 23.1, tight: 18, standard: 3, wide: 1 });
    const pools = [
      { key: "solana:m1", chain: "solana", protocol: "meteora-dlmm", poolAddress: "m1" },
      { key: "solana:m2", chain: "solana", protocol: "meteora-dlmm", poolAddress: "m2" },
      { key: "solana:p1", chain: "solana", protocol: "raydium-clmm", poolAddress: "p1" },
    ] as UnifiedPool[];
    const rwa = new Set(["solana:m1", "solana:p1"]);
    function Many() { usePoolsApr7d(pools, 0, rwa); return null; }
    await act(async () => { root.render(createElement(Many)); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 5)); });
    expect(mocks.calls).toEqual([["m1", "meteora-dlmm", { rwaList: true }], ["m2", "meteora-dlmm"], ["p1", "raydium-clmm", { rwaList: true }]]);
  });
});

it("keeps RHC APR flag-off reads closed and hides a settled value when disabled again", async () => {
  const rhc = { ...pool, key: "robinhood:rhc", chain: "robinhood", protocol: "uniswap-v4-rhc" } as UnifiedPool;
  mocks.calls = []; mocks.payload = cardPayloadWithAprs({ micro: 40, tight: 20, standard: 10, wide: 5 }); mocks.rhcEnabled = false;
  const render = async () => {
    await act(async () => { root.render(createElement(Probe, { onState: keep, pools: [rhc] })); });
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 5)); });
  };
  await render();
  expect(mocks.calls).toEqual([]);
  expect(out[rhc.key]).toEqual({ status: "missing", reason: "No 7-day estimate for this pool yet." });
  mocks.rhcEnabled = true; await render();
  expect(mocks.calls).toHaveLength(1); expect(out[rhc.key]?.status).toBe("ready");
  mocks.rhcEnabled = false; await render();
  expect(mocks.calls).toHaveLength(1);
  expect(out[rhc.key]).toEqual({ status: "missing", reason: "No 7-day estimate for this pool yet." });
});
