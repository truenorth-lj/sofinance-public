import type { Connection, PublicKey } from "@solana/web3.js";
import { describe, expect, it, vi } from "vitest";
import fixture from "../../../../packages/engine/src/fixtures/orca-pool-cbbtc-wbtc.json";

vi.mock("server-only", () => ({}));
import solJupsol from "../../../../packages/engine/src/fixtures/orca-pool-sol-jupsol.json";
import usdcUsdt from "../../../../packages/engine/src/fixtures/orca-pool-usdc-usdt.json";
import nvdaNvdax from "../../../../packages/engine/src/fixtures/orca-pool-nvda-nvdax.json";
import spcxSpcxx from "../../../../packages/engine/src/fixtures/orca-pool-spcx-spcxx.json";
import cbbtcWbtc5bps from "../../../../packages/engine/src/fixtures/orca-pool-cbbtc-wbtc-5bps.json";
import { discoverOrcaPairs, discoverOrcaRwaPairs, orcaPairRow } from "./pairs";
import { fakeOrcaConnection } from "@/lib/range-apr/orca-chain.fixture";

const CBBTC = "cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij";
const viaMultiple = (): Connection => {
  const { connection } = fakeOrcaConnection();
  return { getMultipleAccountsInfo: async (keys: PublicKey[]) => (await connection.getMultipleAccountsInfoAndContext(keys)).value } as unknown as Connection;
};
import { parseOrcaPool } from "@sofinance/engine/protocols/orca/discovery";

describe("Orca pair rows", () => {
  it("maps the captured cbBTC/WBTC pool to a read-only orca-whirlpool row (golden)", () => {
    const row = orcaPairRow(parseOrcaPool(fixture.data)!);
    expect(row).toMatchObject({ protocol: "orca-whirlpool", poolAddress: "4v8ufj8Hj7UvFgtofQJAtzUud5xomwZfEqfCTHZ4wM72",
      symbolA: "cbBTC", symbolB: "WBTC", baseSymbol: "BTC", wrapKind: "same-asset", relatedness: "allowlisted",
      feeTierBps: 1, token2022A: false, token2022B: false, freezeRisk: false, raydiumFeeApr24h: null });
    // LP-share 24h fees / TVL × 365 × 100 ≈ 5.2 %.
    expect(row.estimatedFeeAprPct).toBeCloseTo(207.3769 * 0.87 / 1263790.7035 * 365 * 100, 6);
    expect(row).toMatchSnapshot();
  });

  it("discovers via the Orca API plus one read-only mint batch; cbBTC's on-chain freeze authority is flagged", async () => {
    const fetcher = vi.fn(async () => Response.json(fixture));
    const result = await discoverOrcaPairs({ fetcher: fetcher as unknown as typeof fetch, bypassCache: true, connection: viaMultiple() });
    expect(result).toMatchObject({ protocol: "orca-whirlpool", readOnly: true, freezeAuthoritySource: "onchain" });
    expect(result.pairs).toHaveLength(1);
    // One request per allowlisted pool; only cbBTC/WBTC's answer matches its id here (the other ids get its body).
    expect(fetcher.mock.calls.map(call => String((call as unknown[])[0]))).toEqual([
      "4v8ufj8Hj7UvFgtofQJAtzUud5xomwZfEqfCTHZ4wM72", "DtYKbQELgMZ3ihFUrCcCs9gy4djcUuhwgR7UpxVpP2Tg",
      "4fuUiYxTQ6QCrdSq9ouBYcTM7bqSwYTSyLueGZLTy4T4", "45wDxVxFoN9zCtnQKpBN2eRbKSHb6oggRs84hMa4eTdW",
      "F4nKWCptpuhXPhCaFFyWsiqNsUvVd6xVaE4HKpxmUADm", "32fJx2PJNBVHqTPwufmeTUystaEPmUQ2WhQXFoouiWHb",
    ].map((id) => `https://api.orca.so/v2/solana/pools/${id}`));
    // Same mints as the Meteora row: cbBTC still has a freeze authority, WBTC does not.
    expect(result.pairs[0]).toMatchObject({ freezeRiskA: true, freezeRiskB: false, freezeRisk: true });
  });

  it("falls back to Orca's API tags when the chain read fails", async () => {
    const fetcher = (async () => Response.json(fixture)) as typeof fetch;
    const down = { getMultipleAccountsInfo: async () => { throw new Error("rpc down"); } } as unknown as Connection;
    const result = await discoverOrcaPairs({ fetcher, bypassCache: true, connection: down });
    expect(result.freezeAuthoritySource).toBe("api-tags");
    expect(result.pairs[0]!.freezeRisk).toBe(false);
    expect(orcaPairRow(parseOrcaPool(fixture.data)!, new Map([[CBBTC, { freezeAuthority: true, blockReasons: [], unsupported: [] }]])).freezeRiskA).toBe(true);
  });
});

describe("Orca RWA feed scan (curated allowlist)", () => {
  const bodies = Object.fromEntries([fixture, solJupsol, usdcUsdt, nvdaNvdax, spcxSpcxx, cbbtcWbtc5bps].map((body) => [body.data.address, body]));
  const served = (override?: (address: string, body: { data: Record<string, unknown> }) => Response | null) =>
    vi.fn(async (url: string) => {
      const address = url.slice(url.lastIndexOf("/") + 1);
      const body = structuredClone(bodies[address]) as { data: Record<string, unknown> };
      return override?.(address, body) ?? Response.json(body);
    });

  it("lists the curated pools with their wrap kinds and consistent coverage metadata", async () => {
    const result = await discoverOrcaRwaPairs({ fetcher: served() as unknown as typeof fetch, connection: null });
    // The two cbBTC/WBTC pools share a label, so the 5 bp one (BitGo's WBTC) is keyed by its tier.
    const byPair = Object.fromEntries(result.pairs.map((pair) => [`${pair.symbolA}/${pair.symbolB}${pair.symbolB === "WBTC" && pair.feeTierBps === 5 ? " 5bp" : ""}`, pair]));
    expect(Object.keys(byPair).sort()).toEqual(["NVDA/NVDAx", "SOL/JupSOL", "SPCX/SPCXx", "USDC/USDT", "cbBTC/WBTC", "cbBTC/WBTC 5bp"]);
    expect(byPair["cbBTC/WBTC 5bp"]).toMatchObject({ wrapKind: "same-asset", baseSymbol: "BTC", feeTierBps: 5, adaptiveFee: true, mintB: "5XZw2LKTyrfvfiskJ78AMpackRjPcyCif1WhUsPDuVqQ" });
    expect(byPair["SOL/JupSOL"]).toMatchObject({ protocol: "orca-whirlpool", wrapKind: "lst", baseSymbol: "SOL", relatedness: "allowlisted" });
    expect(byPair["USDC/USDT"]).toMatchObject({ wrapKind: "stable", baseSymbol: "USD" });
    expect(byPair["NVDA/NVDAx"]).toMatchObject({ wrapKind: "suffix-x", baseSymbol: "NVDA", wrappedSymbol: "NVDAx", plainSymbol: "NVDA",
      feeTierBps: 4, token2022A: true, token2022B: true, adaptiveFee: true });
    expect(byPair["SPCX/SPCXx"]).toMatchObject({ wrapKind: "suffix-x", baseSymbol: "SPCX", wrappedSymbol: "SPCXx", plainSymbol: "SPCX",
      feeTierBps: 4, token2022A: true, token2022B: true });
    expect(byPair["cbBTC/WBTC"]).toMatchObject({ wrapKind: "same-asset" });
    // Only the adaptive-fee pools carry the flag (their tier is the base fee).
    for (const pair of ["SOL/JupSOL", "USDC/USDT", "cbBTC/WBTC", "SPCX/SPCXx"]) expect(byPair[pair], pair).not.toHaveProperty("adaptiveFee");
    // The store's publish checks: page counts sum to the scanned pools, every row has a page and an observed time.
    expect(result.scannedPools).toBe(6);
    expect(result.discovery!.pageCounts.reduce((a, b) => a + b, 0)).toBe(result.scannedPools);
    expect(result.pagesFetched).toBe(result.discovery!.pageCounts.length);
    for (const pair of result.pairs) {
      expect(result.discovery!.sourcePages[pair.poolAddress]).toBe(1);
      expect(result.discovery!.poolObservedAt[pair.poolAddress]).toBe(result.fetchedAt);
    }
    expect(result.scanStats).toEqual({ allowlisted: 6, listed: 6, gated: 0, blocked: 0 });
    // Default order: estimated fee APR, highest first.
    const aprs = result.pairs.map((pair) => pair.estimatedFeeAprPct ?? -1);
    expect(aprs).toEqual([...aprs].sort((a, b) => b - a));
  });

  it("fails closed when any pool request fails (nothing to publish), but drops a pool Orca flags", async () => {
    const down = served((address) => address === solJupsol.data.address ? new Response("no", { status: 502 }) : null);
    await expect(discoverOrcaRwaPairs({ fetcher: down as unknown as typeof fetch, connection: null })).rejects.toThrow(/could not be read/);
    const warned = served((address, body) => {
      if (address === nvdaNvdax.data.address) body.data.hasWarning = true;
      return null;
    });
    const result = await discoverOrcaRwaPairs({ fetcher: warned as unknown as typeof fetch, connection: null });
    expect(result.pairs.map((pair) => pair.poolAddress)).not.toContain(nvdaNvdax.data.address);
    expect(result.scanStats).toMatchObject({ allowlisted: 6, listed: 5, gated: 1 });
  });
});
