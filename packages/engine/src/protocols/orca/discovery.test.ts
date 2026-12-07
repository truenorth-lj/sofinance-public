import { describe, expect, it, vi } from "vitest";
import fixture from "../../fixtures/orca-pool-cbbtc-wbtc.json";
import solJupsol from "../../fixtures/orca-pool-sol-jupsol.json";
import usdcUsdt from "../../fixtures/orca-pool-usdc-usdt.json";
import nvdaNvdax from "../../fixtures/orca-pool-nvda-nvdax.json";
import spcxSpcxx from "../../fixtures/orca-pool-spcx-spcxx.json";
import cbbtcWbtc5bps from "../../fixtures/orca-pool-cbbtc-wbtc-5bps.json";
import {
  CBBTC_MINT, JUPSOL_MINT, NVDA_BACKPACK_MINT, NVDAX_MINT, ORCA_ALLOWLISTED_POOLS, ORCA_API_V2, ORCA_WHIRLPOOLS_CONFIG, SPCX_BACKPACK_MINT, SPCXX_MINT, USDC_MINT, USDT_MINT,
  WBTC_NATIVE_MINT, WBTC_WORMHOLE_MINT, WSOL_MINT,
} from "./constants";
import { fetchOrcaPools, OrcaPoolFetchError, parseOrcaPool } from "./discovery";

const POOL = "4v8ufj8Hj7UvFgtofQJAtzUud5xomwZfEqfCTHZ4wM72";
const raw = () => structuredClone(fixture.data) as Record<string, unknown>;

describe("Orca allowlist", () => {
  it("is exactly cbBTC/WBTC (1 bp), SOL/JupSOL, USDC/USDT, NVDA/NVDAx, SPCX/SPCXx and cbBTC/WBTC (5 bp, BitGo WBTC) (LJ 2026-12-07)", () => {
    expect(ORCA_ALLOWLISTED_POOLS).toEqual([
      { poolAddress: POOL, mintA: CBBTC_MINT, mintB: WBTC_WORMHOLE_MINT, baseSymbol: "BTC", wrappedSymbol: "cbBTC", plainSymbol: "WBTC", wrapKind: "same-asset" },
      { poolAddress: "DtYKbQELgMZ3ihFUrCcCs9gy4djcUuhwgR7UpxVpP2Tg", mintA: WSOL_MINT, mintB: JUPSOL_MINT, baseSymbol: "SOL", wrappedSymbol: "SOL", plainSymbol: "JupSOL", wrapKind: "lst" },
      { poolAddress: "4fuUiYxTQ6QCrdSq9ouBYcTM7bqSwYTSyLueGZLTy4T4", mintA: USDC_MINT, mintB: USDT_MINT, baseSymbol: "USD", wrappedSymbol: "USDC", plainSymbol: "USDT", wrapKind: "stable" },
      { poolAddress: "45wDxVxFoN9zCtnQKpBN2eRbKSHb6oggRs84hMa4eTdW", mintA: NVDA_BACKPACK_MINT, mintB: NVDAX_MINT, baseSymbol: "NVDA", wrappedSymbol: "NVDAx", plainSymbol: "NVDA", wrapKind: "suffix-x" },
      { poolAddress: "F4nKWCptpuhXPhCaFFyWsiqNsUvVd6xVaE4HKpxmUADm", mintA: SPCX_BACKPACK_MINT, mintB: SPCXX_MINT, baseSymbol: "SPCX", wrappedSymbol: "SPCXx", plainSymbol: "SPCX", wrapKind: "suffix-x" },
      { poolAddress: "32fJx2PJNBVHqTPwufmeTUystaEPmUQ2WhQXFoouiWHb", mintA: CBBTC_MINT, mintB: WBTC_NATIVE_MINT, baseSymbol: "BTC", wrappedSymbol: "cbBTC", plainSymbol: "WBTC", wrapKind: "same-asset" },
    ]);
    expect(Object.isFrozen(ORCA_ALLOWLISTED_POOLS)).toBe(true);
    expect(ORCA_ALLOWLISTED_POOLS.every((pool) => Object.isFrozen(pool))).toBe(true);
  });

  it.each([
    ["SOL/JupSOL", solJupsol, WSOL_MINT, JUPSOL_MINT, 1, 0.0001, false],
    ["USDC/USDT", usdcUsdt, USDC_MINT, USDT_MINT, 1, 0.0001, false],
    ["NVDA/NVDAx", nvdaNvdax, NVDA_BACKPACK_MINT, NVDAX_MINT, 4, 0.0004, true],
    ["SPCX/SPCXx", spcxSpcxx, SPCX_BACKPACK_MINT, SPCXX_MINT, 4, 0.0004, false],
    ["cbBTC/WBTC 5 bp (BitGo WBTC)", cbbtcWbtc5bps, CBBTC_MINT, WBTC_NATIVE_MINT, 8, 0.0005, true],
  ] as const)("parses the captured %s pool (Orca API v2)", (_name, body, mintA, mintB, tickSpacing, feeRate, adaptive) => {
    const summary = parseOrcaPool(structuredClone(body.data));
    expect(summary).toMatchObject({ mintA, mintB, tickSpacing, feeRate, protocolFeeShare: 0.13, adaptiveFeeEnabled: adaptive });
    expect(summary!.tvlUsd).toBeGreaterThan(0);
  });
});

describe("parseOrcaPool", () => {
  it("parses the captured Orca API v2 pool (golden)", () => {
    const summary = parseOrcaPool(raw());
    expect(summary).toMatchObject({
      poolAddress: POOL, mintA: CBBTC_MINT, mintB: WBTC_WORMHOLE_MINT, symbolA: "cbBTC", symbolB: "WBTC",
      decimalsA: 8, decimalsB: 8, tickSpacing: 1, feeRate: 0.0001, feeTierBps: 1, protocolFeeShare: 0.13,
      adaptiveFeeEnabled: false, programA: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
    });
    expect(summary!.tvlUsd).toBeCloseTo(1263790.70, 2);
    expect(summary!.volume24hUsd).toBeCloseTo(2028277.77, 2);
    expect(summary!.fees24hUsd).toBeCloseTo(207.3769, 4);
    expect(summary!.lpFees24hUsd).toBeCloseTo(207.3769 * 0.87, 4);
    expect(summary).toMatchSnapshot();
  });

  it.each([
    ["non-allowlisted pool", (p: Record<string, unknown>) => { p.address = "D2G7dVp1tSsxKx9hs4PLvG5nECszWLg5A1YzahmFx8Pp"; }],
    ["wrong mint pair", (p: Record<string, unknown>) => { p.tokenMintB = "So11111111111111111111111111111111111111112"; }],
    ["same mint twice", (p: Record<string, unknown>) => { p.tokenMintB = CBBTC_MINT; }],
    ["foreign WhirlpoolsConfig", (p: Record<string, unknown>) => { p.whirlpoolsConfig = "11111111111111111111111111111111"; }],
    ["Orca warning", (p: Record<string, unknown>) => { p.hasWarning = true; }],
    ["non-whirlpool type", (p: Record<string, unknown>) => { p.poolType = "splash"; }],
    ["missing fee rate", (p: Record<string, unknown>) => { delete p.feeRate; }],
    ["out-of-range protocol fee", (p: Record<string, unknown>) => { p.protocolFeeRate = 20_000; }],
  ])("rejects %s", (_name, mutate) => {
    const pool = raw();
    mutate(pool);
    expect(parseOrcaPool(pool)).toBeNull();
  });

  it("accepts the pair in either mint order and rejects non-objects", () => {
    const pool = raw();
    [pool.tokenMintA, pool.tokenMintB] = [pool.tokenMintB, pool.tokenMintA];
    expect(parseOrcaPool(pool)?.poolAddress).toBe(POOL);
    for (const value of [null, undefined, "x", 1, []]) expect(parseOrcaPool(value)).toBeNull();
  });

  it("requires the main config", () => {
    expect(raw().whirlpoolsConfig).toBe(ORCA_WHIRLPOOLS_CONFIG);
  });
});

describe("fetchOrcaPools", () => {
  const byId: Record<string, unknown> = Object.fromEntries([fixture, solJupsol, usdcUsdt, nvdaNvdax, spcxSpcxx, cbbtcWbtc5bps].map((body) => [body.data.address, body]));
  const served = () => vi.fn(async (url: string) => Response.json(byId[url.slice(url.lastIndexOf("/") + 1)]));

  it("GETs each allowlisted pool from Orca API v2 (read-only)", async () => {
    const fetcher = served();
    const pools = await fetchOrcaPools({ fetcher: fetcher as unknown as typeof fetch });
    expect(pools.map(pool => pool.poolAddress)).toEqual(ORCA_ALLOWLISTED_POOLS.map((spec) => spec.poolAddress));
    expect(fetcher).toHaveBeenCalledTimes(ORCA_ALLOWLISTED_POOLS.length);
    for (const [index, spec] of ORCA_ALLOWLISTED_POOLS.entries()) {
      const [url, init] = fetcher.mock.calls[index] as unknown as [string, RequestInit];
      expect(url).toBe(`${ORCA_API_V2}/pools/${spec.poolAddress}`);
      expect(init.method ?? "GET").toBe("GET");
      expect(init.body).toBeUndefined();
    }
  });

  it("strict: a failed request throws (no partial list), a gated pool is still skipped", async () => {
    await expect(fetchOrcaPools({ strict: true, fetcher: (async () => new Response("no", { status: 503 })) as typeof fetch }))
      .rejects.toBeInstanceOf(OrcaPoolFetchError);
    await expect(fetchOrcaPools({ strict: true, fetcher: (async () => { throw new Error("down"); }) as typeof fetch }))
      .rejects.toThrow(/could not be read/);
    const warned = vi.fn(async (url: string) => {
      const body = structuredClone(byId[url.slice(url.lastIndexOf("/") + 1)]) as { data: Record<string, unknown> };
      if (body.data.address === POOL) body.data.hasWarning = true;
      return Response.json(body);
    });
    const pools = await fetchOrcaPools({ strict: true, fetcher: warned as unknown as typeof fetch });
    expect(pools.map((pool) => pool.poolAddress)).not.toContain(POOL);
    expect(pools).toHaveLength(ORCA_ALLOWLISTED_POOLS.length - 1);
  });

  it("skips failed or gated pools and ignores non-allowlisted ids", async () => {
    expect(await fetchOrcaPools({ fetcher: (async () => new Response("no", { status: 503 })) as typeof fetch })).toEqual([]);
    expect(await fetchOrcaPools({ fetcher: (async () => { throw new Error("down"); }) as typeof fetch })).toEqual([]);
    expect(await fetchOrcaPools({ fetcher: (async () => Response.json({ data: { ...fixture.data, hasWarning: true } })) as typeof fetch })).toEqual([]);
    const fetcher = vi.fn(async () => Response.json(fixture));
    expect(await fetchOrcaPools({ fetcher: fetcher as unknown as typeof fetch, poolAddresses: ["D2G7dVp1tSsxKx9hs4PLvG5nECszWLg5A1YzahmFx8Pp"] })).toEqual([]);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("propagates caller aborts", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(fetchOrcaPools({ signal: controller.signal, fetcher: (async (_u: string, init?: RequestInit) => {
      init?.signal?.throwIfAborted(); return Response.json(fixture);
    }) as typeof fetch })).rejects.toThrow();
  });
});
