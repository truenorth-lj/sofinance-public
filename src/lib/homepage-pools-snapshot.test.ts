import { beforeEach, expect, it, vi } from "vitest";
import { snapshotFailedToLoadAprs } from "./homepage-pools";
import { loadHomepagePoolsSnapshot } from "./homepage-pools-snapshot";
import { listPublicPoolPageModels } from "./public-pool-pages";
import { payloadFixture } from "./range-apr/payload.fixture";
import { UNIV4_RHC_ALLOWLISTED_POOLS } from "@sofinance/engine/protocols/uniswap-v4/constants";
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ unstable_cache: <T>(read: T) => read }));
const BYREAL_POOL = "7u3Sxhz2dpBTk7P9fgsnTeHA1rv2Es5R5rewaW7iNJnN";
const backend = vi.hoisted(() => ({
  enabled: false, solana: vi.fn(), rhc: vi.fn(), solanaApr: vi.fn(), rhcApr: vi.fn(),
  discoveries: vi.fn((): string[] => ["uniswap-v4-rhc"]),
  pools: vi.fn(), policy: vi.fn(), rangeApr: vi.fn(),
  storeEnabled: false, gatewayUrl: undefined as string | undefined, databaseUrl: undefined as string | undefined,
}));
vi.mock("@/lib/rwa-store", () => ({ getRwaPairs: backend.solana, getPoolAprSnapshot: backend.solanaApr }));
vi.mock("@/lib/dex/uniswap-v4-rhc/snapshot", () => ({ getRhcPoolsSnapshot: backend.rhc, getRhcAprSnapshot: backend.rhcApr }));
vi.mock("@/lib/config/rwa-env", () => ({ getRwaConfig: () => ({ enabled: backend.storeEnabled, gatewayUrl: backend.gatewayUrl, databaseUrl: backend.databaseUrl }) }));
vi.mock("@/lib/dex", () => ({
  dexRegistry: { enabledPublicPoolDiscoveries: () => backend.discoveries() },
  protocolPoolReadPolicyFor: (id: string) => backend.policy(id),
  readProtocolPools: (id: string) => backend.pools(id),
  readProtocolRangeApr: (id: string, poolId: string) => backend.rangeApr(id, poolId),
}));
vi.mock("@/lib/protocol-flags", async load => ({ ...await load<typeof import("@/lib/protocol-flags")>(),
  isRhcApr7dEnabled: () => backend.enabled, isRhcUniv4DiscoveryEnabled: () => true }));
const spec = UNIV4_RHC_ALLOWLISTED_POOLS[0]!;
const spcxRow = (poolAddress: string, protocol: string, tvlUsd: number) => ({
  poolAddress, protocol, mintA: "SPCXxcqXj6e5dJDVNovHN8744zkbhM2bYudU45BimGb", mintB: "Xs3oZwbHvqis4NYcf4YKWmEia2eC84wSiVrcYcTqpH8",
  symbolA: "SPCX", symbolB: "SPCXx", nameA: "SpaceX - Backpack Securities", nameB: "SpaceX xStock",
  wrappedSymbol: "SPCXx", plainSymbol: "SPCX", feeTierBps: 1, tvlUsd, volume24hUsd: 1000, estimatedFeeAprPct: 1,
  token2022A: true, token2022B: true, freezeRisk: false,
});

beforeEach(() => {
  vi.resetAllMocks(); backend.enabled = false; backend.storeEnabled = false; backend.gatewayUrl = undefined; backend.databaseUrl = undefined;
  backend.discoveries.mockReturnValue(["uniswap-v4-rhc"]);
  backend.policy.mockImplementation((id: string) => ({ snapshotBacked: id === "uniswap-v4-rhc", rangeAprUnavailableMessage: "" }));
  backend.pools.mockImplementation((id: string) => (id === "uniswap-v4-rhc" ? backend.rhc() : Promise.resolve(null)));
  backend.rangeApr.mockResolvedValue(null);
  const at = new Date().toISOString();
  backend.solana.mockResolvedValue({ fetchedAt: at, pairs: [{ poolAddress: "solana-pool", protocol: "raydium-clmm", mintA: "a", mintB: "b",
    symbolA: "STOCKx", symbolB: "STOCK", nameA: "Stock x", nameB: "Stock", wrappedSymbol: "STOCKx", plainSymbol: "STOCK",
    feeTierBps: 25, tvlUsd: 100_000, volume24hUsd: 1000, estimatedFeeAprPct: 1, token2022A: false, token2022B: false, freezeRisk: false }] });
  backend.rhc.mockResolvedValue({ fetchedAt: at, snapshot: { stale: false }, pools: [{ poolId: spec.poolId, status: "listed", tick: 0, price: 1,
    estimatedApr: null, warnings: [], token0: { name: "A", symbol: spec.currency0.symbol }, token1: { name: "B", symbol: spec.currency1.symbol } }] });
  const payload = payloadFixture();
  payload.freshness = { snapshotAt: at, chainObservedAt: at, volumeObservedAt: at, stale: false };
  backend.solanaApr.mockResolvedValue(payload); backend.rhcApr.mockResolvedValue(payload);
});
it("keeps Solana APR reads enabled and skips RHC APR when its flag is off", async () => {
  const snapshot = await loadHomepagePoolsSnapshot();
  expect(snapshot).not.toBeNull();
  expect(snapshot!.pools.some(pool => pool.chain === "robinhood")).toBe(true);
  expect(backend.solanaApr).toHaveBeenCalledExactlyOnceWith("solana-pool");
  expect(backend.rhcApr).not.toHaveBeenCalled();
});
it("reads both saved APR sources when the same RHC flag is on", async () => {
  backend.enabled = true;
  expect(await loadHomepagePoolsSnapshot()).not.toBeNull();
  expect(backend.solanaApr).toHaveBeenCalledExactlyOnceWith("solana-pool");
  expect(backend.rhcApr).toHaveBeenCalledExactlyOnceWith(spec.poolId);
});
it("shares one snapshot load when generateMetadata and the page ask together", async () => {
  const [first, second] = await Promise.all([loadHomepagePoolsSnapshot(), loadHomepagePoolsSnapshot()]);
  expect(first).toBe(second);
  expect(backend.solanaApr).toHaveBeenCalledExactlyOnceWith("solana-pool");
});
it("puts a ready 7d APR on the snapshot so a pool page model shows the same percent", async () => {
  const snapshot = await loadHomepagePoolsSnapshot();
  expect(snapshotFailedToLoadAprs(snapshot)).toBe(false);
  expect(Object.values(snapshot!.apr7d).length).toBeGreaterThan(0);
  const [key, apr] = Object.entries(snapshot!.apr7d)[0]!;
  const model = listPublicPoolPageModels(snapshot).find((page) => page.pool.key === key);
  expect(model?.apr7d).toBe(`${apr.toFixed(2)}%`);
  expect(model?.apr7d).not.toBe("—");
});

it("leaves a saved APR snapshot older than 48h out of the snapshot's apr7d (the client fallback never gets an expired number)", async () => {
  const old = new Date(Date.now() - 49 * 3_600_000).toISOString();
  const payload = payloadFixture();
  payload.freshness = { snapshotAt: old, chainObservedAt: old, volumeObservedAt: old, stale: true };
  backend.solanaApr.mockResolvedValue(payload); backend.rhcApr.mockResolvedValue(payload);
  const snapshot = await loadHomepagePoolsSnapshot();
  expect(snapshot).not.toBeNull();
  expect(snapshot!.pools.length).toBeGreaterThan(0);
  expect(snapshot!.apr7d).toEqual({});
  expect(snapshot!.apr7dDelayed).toBeUndefined();

  const recent = new Date(Date.now() - 47 * 3_600_000).toISOString();
  payload.freshness = { snapshotAt: recent, chainObservedAt: recent, volumeObservedAt: recent, stale: true };
  const delayed = await loadHomepagePoolsSnapshot();
  expect(Object.keys(delayed!.apr7d).length).toBeGreaterThan(0); // under 48h: kept (labelled delayed)
  expect(Object.keys(delayed!.apr7dDelayed ?? {}).length).toBeGreaterThan(0);
});

it("keeps a fresh APR unmarked and a 26–48h snapshot labelled delayed", async () => {
  const freshAt = new Date().toISOString();
  const payload = payloadFixture();
  payload.freshness = { snapshotAt: freshAt, chainObservedAt: freshAt, volumeObservedAt: freshAt, stale: false };
  backend.solanaApr.mockResolvedValue(payload);
  const fresh = await loadHomepagePoolsSnapshot();
  expect(Object.keys(fresh!.apr7d).length).toBeGreaterThan(0);
  expect(fresh!.apr7dDelayed).toBeUndefined();

  const delayedAt = new Date(Date.now() - 27 * 3_600_000).toISOString();
  payload.freshness = { snapshotAt: delayedAt, chainObservedAt: delayedAt, volumeObservedAt: delayedAt, stale: true };
  const delayed = await loadHomepagePoolsSnapshot();
  const [key] = Object.keys(delayed!.apr7d);
  expect(key).toBeTruthy();
  expect(delayed!.apr7dDelayed?.[key!]).toBe(true);
  const model = listPublicPoolPageModels(delayed).find((page) => page.pool.key === key);
  expect(delayed!.apr7dDelayed?.[key!]).toBe(true);
  expect(model?.apr7d).not.toBe("—");
});

it("does not record an empty APR map when every read fails (homepage still renders the pools)", async () => {
  backend.solanaApr.mockRejectedValue(new Error("store down"));
  const snapshot = await loadHomepagePoolsSnapshot();
  expect(snapshot).not.toBeNull();
  expect(snapshot!.pools.length).toBeGreaterThan(0);
  expect(snapshotFailedToLoadAprs(snapshot)).toBe(true);
});

it("merges an enabled Byreal discovery and keeps its range APR off the Raydium snapshot", async () => {
  const at = new Date().toISOString();
  const stock = { poolAddress: "solana-pool", protocol: "raydium-clmm", mintA: "a", mintB: "b",
    symbolA: "STOCKx", symbolB: "STOCK", nameA: "Stock x", nameB: "Stock", wrappedSymbol: "STOCKx", plainSymbol: "STOCK",
    feeTierBps: 25, tvlUsd: 100_000, volume24hUsd: 1000, estimatedFeeAprPct: 1, token2022A: false, token2022B: false, freezeRisk: false };
  backend.solana.mockResolvedValue({ fetchedAt: at, pairs: [stock, spcxRow("raydium-spcx", "raydium-clmm", 200_000)] });
  backend.discoveries.mockReturnValue(["uniswap-v4-rhc", "byreal-clmm"]);
  backend.pools.mockImplementation((id: string) => {
    if (id === "uniswap-v4-rhc") return backend.rhc();
    if (id === "byreal-clmm") return Promise.resolve({ protocol: "byreal-clmm", pairs: [spcxRow(BYREAL_POOL, "byreal-clmm", 34_720)], fetchedAt: at });
    return Promise.resolve(null);
  });
  const payload = payloadFixture();
  payload.freshness = { snapshotAt: at, chainObservedAt: at, volumeObservedAt: at, stale: false };
  backend.rangeApr.mockImplementation(async (id: string, poolId: string) => (id === "byreal-clmm" && poolId === BYREAL_POOL ? payload : null));
  const snapshot = await loadHomepagePoolsSnapshot();
  expect(snapshot!.pools.some((pool) => pool.poolAddress === BYREAL_POOL && pool.protocol === "byreal-clmm")).toBe(true);
  expect(listPublicPoolPageModels(snapshot).map((page) => page.slug)).toContain("spcx-spcxx-byreal");
  expect(snapshot!.apr7d[`solana:${BYREAL_POOL}`]).toEqual(expect.any(Number));
  expect(backend.solanaApr).not.toHaveBeenCalledWith(BYREAL_POOL);
});

it("keeps the Byreal pool and omits its 7d APR when the range-APR read fails", async () => {
  const at = new Date().toISOString();
  backend.discoveries.mockReturnValue(["uniswap-v4-rhc", "byreal-clmm"]);
  backend.pools.mockImplementation((id: string) => {
    if (id === "uniswap-v4-rhc") return backend.rhc();
    if (id === "byreal-clmm") return Promise.resolve({ protocol: "byreal-clmm", pairs: [spcxRow(BYREAL_POOL, "byreal-clmm", 34_720)], fetchedAt: at });
    return Promise.resolve(null);
  });
  backend.rangeApr.mockImplementation(async (id: string) => {
    if (id === "byreal-clmm") throw new Error("no series");
    return null;
  });
  const snapshot = await loadHomepagePoolsSnapshot();
  expect(snapshot!.pools.some((pool) => pool.poolAddress === BYREAL_POOL)).toBe(true);
  expect(snapshot!.apr7d[`solana:${BYREAL_POOL}`]).toBeUndefined();
  expect(snapshotFailedToLoadAprs(snapshot)).toBe(false);
  expect(backend.solanaApr).not.toHaveBeenCalledWith(BYREAL_POOL);
});

it("includes Byreal when the store is on, the gateway is unset, and a database URL is set", async () => {
  const at = new Date().toISOString();
  backend.storeEnabled = true;
  backend.databaseUrl = "postgres://rwa.internal/sofinance";
  backend.solana.mockResolvedValue({ fetchedAt: at, pairs: [spcxRow("raydium-spcx", "raydium-clmm", 200_000)] });
  backend.discoveries.mockReturnValue(["uniswap-v4-rhc", "byreal-clmm"]);
  backend.pools.mockImplementation((id: string) => {
    if (id === "uniswap-v4-rhc") return backend.rhc();
    if (id === "byreal-clmm") return Promise.resolve({ protocol: "byreal-clmm", pairs: [spcxRow(BYREAL_POOL, "byreal-clmm", 34_720)], fetchedAt: at });
    return Promise.resolve(null);
  });
  const snapshot = await loadHomepagePoolsSnapshot();
  expect(backend.pools).toHaveBeenCalledWith("byreal-clmm");
  expect(snapshot!.pools.some((pool) => pool.poolAddress === BYREAL_POOL && pool.protocol === "byreal-clmm")).toBe(true);
  expect(listPublicPoolPageModels(snapshot).map((page) => page.slug)).toContain("spcx-spcxx-byreal");
});

it("skips live discovery when the store is on and neither a database nor a gateway is configured", async () => {
  backend.storeEnabled = true;
  backend.discoveries.mockReturnValue(["uniswap-v4-rhc", "byreal-clmm"]);
  const snapshot = await loadHomepagePoolsSnapshot();
  expect(backend.pools).toHaveBeenCalledWith("uniswap-v4-rhc");
  expect(backend.pools).not.toHaveBeenCalledWith("byreal-clmm");
  expect(snapshot!.pools.some((pool) => pool.protocol === "byreal-clmm")).toBe(false);
});
