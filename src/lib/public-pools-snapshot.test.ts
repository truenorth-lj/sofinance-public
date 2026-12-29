import { beforeEach, describe, expect, it, vi } from "vitest";
import type { HomepagePool } from "@/lib/homepage-pools";

const readProtocolRangeApr = vi.hoisted(() => vi.fn());
const getPoolAprSnapshot = vi.hoisted(() => vi.fn());
const getRhcAprSnapshot = vi.hoisted(() => vi.fn());
const protocolPoolReadPolicyFor = vi.hoisted(() => vi.fn());

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ unstable_cache: (fn: unknown) => fn }));
vi.mock("@/lib/dex", () => ({
  dexRegistry: { enabledPublicPoolDiscoveries: () => [] },
  readProtocolPools: vi.fn(),
  readProtocolRangeApr,
  protocolPoolReadPolicyFor,
}));
vi.mock("@/lib/rwa-store", () => ({ getPoolAprSnapshot }));
vi.mock("@/lib/dex/uniswap-v4-rhc/snapshot", () => ({ getRhcAprSnapshot }));
vi.mock("@/lib/homepage-pools-snapshot", () => ({
  loadHomepagePoolsSnapshot: vi.fn(),
  HOMEPAGE_POOLS_REVALIDATE_SECONDS: 900,
}));

import { readAprPayload } from "./public-pools-snapshot";

const pool = (protocol: HomepagePool["protocol"], poolAddress: string): HomepagePool => ({
  key: `${protocol}:${poolAddress}`,
  chain: protocol === "uniswap-v4-rhc" ? "robinhood" : protocol.includes("base") || protocol.startsWith("aero") ? "base" : "solana",
  protocol,
  poolAddress,
  pairLabel: "A/B",
  symbolA: "A",
  symbolB: "B",
  nameA: "A",
  nameB: "B",
  mintA: "a",
  mintB: "b",
  feeTierBps: 1,
  tvlUsd: 1,
  volume24hUsd: 1,
  poolFeeApr24hPct: 1,
});

describe("readAprPayload", () => {
  beforeEach(() => {
    readProtocolRangeApr.mockReset();
    getPoolAprSnapshot.mockReset();
    getRhcAprSnapshot.mockReset();
    protocolPoolReadPolicyFor.mockReset();
    protocolPoolReadPolicyFor.mockReturnValue({ snapshotBacked: false });
  });

  it("uses the saved pool snapshot when Meteora or Orca protocol range APR is off", async () => {
    readProtocolRangeApr.mockResolvedValue(null);
    getPoolAprSnapshot.mockResolvedValue({ poolId: "saved" });
    await expect(readAprPayload(pool("meteora-dlmm", "met"))).resolves.toEqual({ poolId: "saved" });
    await expect(readAprPayload(pool("orca-whirlpool", "orca"))).resolves.toEqual({ poolId: "saved" });
    expect(getPoolAprSnapshot).toHaveBeenCalledWith("met");
    expect(getPoolAprSnapshot).toHaveBeenCalledWith("orca");
  });

  it("uses the saved Raydium snapshot when the registry has no payload", async () => {
    readProtocolRangeApr.mockResolvedValue(null);
    getPoolAprSnapshot.mockResolvedValue({ poolId: "ray" });
    await expect(readAprPayload(pool("raydium-clmm", "ray"))).resolves.toEqual({ poolId: "ray" });
  });

  it("uses the Robinhood Chain snapshot when the registry has no payload", async () => {
    readProtocolRangeApr.mockResolvedValue(null);
    protocolPoolReadPolicyFor.mockReturnValue({ snapshotBacked: true });
    getRhcAprSnapshot.mockResolvedValue({ poolId: "rhc" });
    await expect(readAprPayload(pool("uniswap-v4-rhc", "0xrhc"))).resolves.toEqual({ poolId: "rhc" });
  });

  it("keeps a registry payload when the venue serves one", async () => {
    readProtocolRangeApr.mockResolvedValue({ poolId: "live" });
    await expect(readAprPayload(pool("byreal-clmm", "byr"))).resolves.toEqual({ poolId: "live" });
    expect(getPoolAprSnapshot).not.toHaveBeenCalled();
  });
});
