import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const calls = vi.hoisted(() => ({ discover: vi.fn(), profile: vi.fn(), liquidity: vi.fn() }));
vi.mock("../rwa-pairs", async (load) => ({ ...await load<object>(), discoverRwaPairs: calls.discover }));
vi.mock("../pool-range-apr", async (load) => ({ ...await load<object>(), loadVolumeProfile: calls.profile }));
vi.mock("../range-apr/onchain-liquidity", () => ({ readOnchainPoolLiquidity: calls.liquidity }));
import { POOL_PROTOCOL_IDS } from "@sofinance/engine/protocols/types";
import { RAYDIUM_ECONOMICS_SOURCE } from "../pool-range-apr";
import { FEED_KEY } from "../rwa-store-types";
import { solanaIconSources } from "../token-icons/resolve";
import { poolSourceFor, scanPoolSources } from "./registry";
import { dexRegistry } from "@/lib/dex";
import { raydiumPoolSource } from "./raydium";

describe("pool source registry", () => {
  it("registers Raydium (existing feed key), Meteora, Orca and Byreal (their own feeds)", async () => {
    const sources = await scanPoolSources();
    expect(sources.map((source) => source.id)).toEqual(["raydium-clmm", "meteora-dlmm", "orca-whirlpool", "byreal-clmm"]);
    expect(sources[1]).toMatchObject({ feedKey: "meteora-dlmm-rwa-v1", displayName: "Meteora" });
    expect(sources[2]).toMatchObject({ feedKey: "orca-whirlpool-rwa-v1", displayName: "Orca", chain: "solana" });
    expect(sources[3]).toMatchObject({ feedKey: "byreal-clmm-rwa-v1", displayName: "Byreal", chain: "solana" });
    expect(Object.isFrozen(sources)).toBe(true);
    expect(sources).toEqual(await dexRegistry.poolSources());
    expect(sources[0]).toBe(raydiumPoolSource);
    expect(raydiumPoolSource).toMatchObject({ chain: "solana", feedKey: FEED_KEY, displayName: "Raydium", economics: RAYDIUM_ECONOMICS_SOURCE });
    expect(raydiumPoolSource.presets).toBeUndefined();
  });

  it("refreshes Meteora, Orca and Byreal rows on their own paths, every other protocol (and rows without one) on the Raydium path", async () => {
    expect((await poolSourceFor("meteora-dlmm")).id).toBe("meteora-dlmm");
    expect((await poolSourceFor("orca-whirlpool")).id).toBe("orca-whirlpool");
    expect((await poolSourceFor("byreal-clmm")).id).toBe("byreal-clmm");
    for (const protocol of [...POOL_PROTOCOL_IDS.filter((id) => id !== "meteora-dlmm" && id !== "orca-whirlpool" && id !== "byreal-clmm"), undefined]) expect(await poolSourceFor(protocol)).toBe(raydiumPoolSource);
  });
});

describe("raydiumPoolSource passes arguments through unchanged", () => {
  it("discover", async () => {
    const result = { pairs: [] };
    calls.discover.mockResolvedValue(result);
    const options = { minTvl: 0, maxPages: 10, sortBy: "estimatedFeeApr" as const, signal: new AbortController().signal };
    await expect(raydiumPoolSource.discover(options)).resolves.toBe(result);
    expect(calls.discover).toHaveBeenCalledWith(options);
  });

  it("loadProfile: no economics override, same upstream object", async () => {
    const profile = { economics: {} };
    calls.profile.mockResolvedValue(profile);
    const upstream = { retry: { signal: new AbortController().signal } };
    await expect(raydiumPoolSource.loadProfile("pool", fetch, 123, upstream)).resolves.toBe(profile);
    expect(calls.profile).toHaveBeenCalledWith("pool", fetch, 123, upstream);
    expect(calls.profile.mock.calls[0]![3]).toBe(upstream);
  });

  it("readLiquidity", async () => {
    const chain = { mintA: "a" };
    const connection = {} as never;
    calls.liquidity.mockResolvedValue(chain);
    await expect(raydiumPoolSource.readLiquidity("pool", connection)).resolves.toBe(chain);
    expect(calls.liquidity).toHaveBeenCalledWith("pool", connection);
  });

  it("iconSources: Jupiter then Raydium", () => {
    expect(raydiumPoolSource.iconSources().map((entry) => entry.source)).toEqual(solanaIconSources().map((entry) => entry.source));
    expect(raydiumPoolSource.iconSources().map((entry) => entry.source)).toEqual(["jupiter", "raydium"]);
  });
});
