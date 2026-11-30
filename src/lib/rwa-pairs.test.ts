import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const freezeMock = vi.hoisted(() => ({ read: vi.fn<(connection: unknown, mints: string[]) => Promise<Map<string, boolean | { freezeAuthority: boolean; blockReasons: string[] }>>>(async () => new Map()) }));
// Tests give a freeze-authority boolean (no block) or a full MintSafety per mint.
vi.mock("./onchain-mint-freeze", () => ({
  readMintSafety: async (connection: unknown, mints: string[]) => {
    const read = (await freezeMock.read(connection, mints)) as Map<string, boolean | object>;
    return new Map([...read].map(([mint, value]) => [mint, typeof value === "boolean" ? { freezeAuthority: value, blockReasons: [] } : value]));
  },
}));
vi.mock("@sofinance/engine/rpc", () => ({ rpcConnection: () => ({}) }));

import { listablePairs } from "./rwa-listable";
import type { RwaPairRow } from "./rwa-pairs";
import {
  applyOnchainFreezeRisk,
  blockOf,
  clearRwaPairsCache,
  discoverRwaPairs,
  getCachedRwaPairs,
  isAllowlistedPoolCandidate,
  parseRaydiumPoolAsRwaPair,
} from "./rwa-pairs";
import { clearJupiterTagsCache } from "./rwa-jupiter-tags";
import { clearXstocksWhitelistCache } from "./rwa-xstocks-whitelist";
import { TOKEN_2022_PROGRAM_ID } from "./rwa-pairing";
import { CBBTC_MINT, CBBTC_WBTC_CLMM_POOL_ID, HSOL_MINT, NATIVE_SOL_MINT, SOL_HSOL_CLMM_POOL_ID, USDC_MINT, USDC_USDT_CLMM_POOL_ID, USDT_MINT, WBTC_PORTAL_MINT } from "./rwa-allowlist";
import { HSOL_STAKE_POOL, HSOL_STAKE_POOL_PROGRAM, STAKE_POOL_MINT_OFFSET, STAKE_POOL_MIN_LEN, STAKE_POOL_TOKEN_PROGRAM_OFFSET, STAKE_POOL_TOKEN_SUPPLY_OFFSET, STAKE_POOL_TOTAL_LAMPORTS_OFFSET, clearHsolRateCache } from "@sofinance/engine/hsol-rate";
import { PublicKey } from "@solana/web3.js";

const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const MINT_A = "MintA1111111111111111111111111111111111111";
const MINT_B = "MintB1111111111111111111111111111111111111";
const MINT_C = "MintC1111111111111111111111111111111111111";
const MINT_D = "MintD1111111111111111111111111111111111111";

function poolFixture(overrides: Record<string, unknown> = {}) {
  return {
    type: "Concentrated",
    id: "Pool1111111111111111111111111111111111111",
    feeRate: 0.0005,
    tvl: 10_000,
    mintA: {
      address: MINT_A,
      symbol: "MSTRx",
      name: "MicroStrategy xStock",
      programId: TOKEN_2022_PROGRAM_ID,
      tags: ["hasFreeze"],
      extensions: { tips: { text: "This is a Backed tokenized equity." } },
    },
    mintB: {
      address: MINT_B,
      symbol: "MSTR",
      name: "Strategy - Backpack Securities",
      programId: TOKEN_2022_PROGRAM_ID,
      tags: ["hasFreeze"],
      extensions: {},
    },
    day: {
      volume: 50_000,
      volumeFee: 25,
      feeApr: 91.25,
    },
    ...overrides,
  };
}

const defaultQualifiers = {
  jupiterTagsByMint: new Map<string, string[]>([
    [MINT_A, ["stocks", "rwa", "xstocks"]],
    [MINT_B, ["stocks", "rwa", "backpack"]],
  ]),
  xstocksMints: new Set<string>(),
};

describe("parseRaydiumPoolAsRwaPair", () => {
  it("parses a matching CLMM pool with yield metrics and risk flags", () => {
    const row = parseRaydiumPoolAsRwaPair(poolFixture(), defaultQualifiers);
    expect(row).not.toBeNull();
    expect(row!.poolAddress).toMatch(/^Pool/);
    expect(row!.wrappedSymbol).toBe("MSTRx");
    expect(row!.plainSymbol).toBe("MSTR");
    expect(row!.feeTierBps).toBeCloseTo(5, 5);
    expect(row!.tvlUsd).toBe(10_000);
    expect(row!.volume24hUsd).toBe(50_000);
    expect(row!.fees24hUsd).toBe(25);
    expect(row!.raydiumFeeApr24h).toBe(91.25);
    expect(row!.estimatedFeeAprPct).toBeCloseTo(91.25, 6);
    expect(row!.estimatedFeeAprLabel).toMatch(/24h pool fees/i);
    expect(row!.token2022A).toBe(true);
    expect(row!.freezeRisk).toBe(true);
    expect(row!.relatedness).toBe("both-jupiter-tagged");
    expect(row!.preferredTags).toBe(true);
  });

  it("returns null for RWA/USDC pools", () => {
    const row = parseRaydiumPoolAsRwaPair(
      poolFixture({
        mintB: {
          address: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
          symbol: "USDC",
          name: "USD Coin",
          programId: TOKEN_PROGRAM,
          tags: ["hasFreeze"],
          extensions: {},
        },
      }),
      defaultQualifiers,
    );
    expect(row).toBeNull();
  });

  it("returns null when Jupiter tags and whitelist are missing", () => {
    const row = parseRaydiumPoolAsRwaPair(poolFixture(), {
      jupiterTagsByMint: new Map(),
      xstocksMints: new Set(),
    });
    expect(row).toBeNull();
  });

  it("accepts whitelist-only qualification", () => {
    const row = parseRaydiumPoolAsRwaPair(poolFixture(), {
      jupiterTagsByMint: new Map(),
      xstocksMints: new Set([MINT_A, MINT_B]),
    });
    expect(row).not.toBeNull();
    expect(row!.relatedness).toBe("both-whitelisted");
  });

  it("returns null for malformed rows", () => {
    expect(parseRaydiumPoolAsRwaPair(null)).toBeNull();
    expect(parseRaydiumPoolAsRwaPair({ id: "x" })).toBeNull();
  });

  it("accepts the curated USDC/USDT CLMM pool without Jupiter tags", () => {
    const row = parseRaydiumPoolAsRwaPair(
      poolFixture({
        id: USDC_USDT_CLMM_POOL_ID,
        feeRate: 0.0001,
        tvl: 1_930_519.13,
        mintA: {
          address: USDC_MINT,
          symbol: "USDC",
          name: "USD Coin",
          programId: TOKEN_PROGRAM,
          tags: ["hasFreeze"],
          extensions: {},
        },
        mintB: {
          address: USDT_MINT,
          symbol: "USDT",
          name: "USDT",
          programId: TOKEN_PROGRAM,
          tags: ["hasFreeze"],
          extensions: {},
        },
        day: { volume: 2_477_142.39, volumeFee: 247.71, feeApr: 4.68 },
      }),
    );
    expect(row).not.toBeNull();
    expect(row!.wrapKind).toBe("stable");
    expect(row!.relatedness).toBe("allowlisted");
    expect(row!.qualificationA).toBe("allowlist");
    expect(row!.qualificationB).toBe("allowlist");
    expect(row!.wrappedSymbol).toBe("USDC");
    expect(row!.plainSymbol).toBe("USDT");
    expect(row!.baseSymbol).toBe("USD");
    expect(row!.feeTierBps).toBeCloseTo(1, 5);
    expect(row!.token2022A).toBe(false);
    expect(isAllowlistedPoolCandidate({ id: USDC_USDT_CLMM_POOL_ID, mintA: { address: USDC_MINT, symbol: "USDC" }, mintB: { address: USDT_MINT, symbol: "USDT" } })).not.toBeNull();
  });

  it("accepts the curated SOL/hSOL CLMM pool as an LST pair and displays SOL, not WSOL", () => {
    const row = parseRaydiumPoolAsRwaPair(
      poolFixture({
        id: SOL_HSOL_CLMM_POOL_ID,
        feeRate: 0.0001,
        tvl: 96_000,
        mintA: { address: NATIVE_SOL_MINT, symbol: "WSOL", name: "Wrapped SOL", programId: TOKEN_PROGRAM, tags: [], extensions: {} },
        mintB: { address: HSOL_MINT, symbol: "hSOL", name: "Helius Staked SOL", programId: TOKEN_PROGRAM, tags: [], extensions: {} },
      }),
    );
    expect(row).not.toBeNull();
    expect(row!.wrapKind).toBe("lst");
    expect(row!.relatedness).toBe("allowlisted");
    expect(row!.baseSymbol).toBe("SOL");
    expect(row!.wrappedSymbol).toBe("SOL");
    expect(row!.plainSymbol).toBe("hSOL");
    expect(row!.symbolA).toBe("SOL");
    expect(row!.symbolB).toBe("hSOL");
    expect(row!.nameA).toBe("SOL");
    expect(isAllowlistedPoolCandidate({
      id: SOL_HSOL_CLMM_POOL_ID,
      mintA: { address: NATIVE_SOL_MINT, symbol: "WSOL" },
      mintB: { address: HSOL_MINT, symbol: "hSOL" },
    })).not.toBeNull();
  });

  it("accepts the curated cbBTC/WBTC CLMM pool as a same-asset pair with no fair price", () => {
    const fixture = poolFixture({
      id: CBBTC_WBTC_CLMM_POOL_ID,
      feeRate: 0.0001,
      tvl: 131_000,
      mintA: { address: CBBTC_MINT, symbol: "cbBTC", name: "Coinbase Wrapped BTC", programId: TOKEN_PROGRAM, tags: ["hasFreeze"], extensions: {} },
      mintB: { address: WBTC_PORTAL_MINT, symbol: "WBTC", name: "Wrapped BTC (Wormhole)", programId: TOKEN_PROGRAM, tags: [], extensions: {} },
    });
    const row = parseRaydiumPoolAsRwaPair(fixture);
    expect(row).not.toBeNull();
    expect(row!.wrapKind).toBe("same-asset");
    expect(row!.relatedness).toBe("allowlisted");
    expect(row!.qualificationA).toBe("allowlist");
    expect(row!.baseSymbol).toBe("BTC");
    expect(row!.wrappedSymbol).toBe("cbBTC");
    expect(row!.plainSymbol).toBe("WBTC");
    expect(row!.symbolA).toBe("cbBTC");
    expect(row!.symbolB).toBe("WBTC");
    expect(row!.feeTierBps).toBeCloseTo(1, 5);
    expect(row!.fairPriceBPerA).toBeUndefined();
    expect(row!.freezeRiskA).toBe(true);
    // Wrong id, or the id with BitGo's native WBTC mint, is not the curated pool.
    expect(parseRaydiumPoolAsRwaPair({ ...fixture, id: "DifferentCbbtcWbtcPool11111111111111111111" })).toBeNull();
    expect(parseRaydiumPoolAsRwaPair({
      ...fixture,
      mintB: { address: "5XZw2LKTyrfvfiskJ78AMpackRjPcyCif1WhUsPDuVqQ", symbol: "WBTC", name: "Wrapped BTC", programId: TOKEN_PROGRAM, tags: [], extensions: {} },
    })).toBeNull();
  });

  it("rejects a different USDC/USDT pool id and a mint mismatch on the allowlisted id", () => {
    expect(
      parseRaydiumPoolAsRwaPair(
        poolFixture({
          id: "DifferentUsdcUsdtPool1111111111111111111",
          mintA: { address: USDC_MINT, symbol: "USDC", name: "USD Coin", programId: TOKEN_PROGRAM, tags: [], extensions: {} },
          mintB: { address: USDT_MINT, symbol: "USDT", name: "USDT", programId: TOKEN_PROGRAM, tags: [], extensions: {} },
        }),
      ),
    ).toBeNull();
    expect(
      parseRaydiumPoolAsRwaPair(
        poolFixture({
          id: USDC_USDT_CLMM_POOL_ID,
          mintA: { address: USDC_MINT, symbol: "USDC", name: "USD Coin", programId: TOKEN_PROGRAM, tags: [], extensions: {} },
          mintB: {
            address: "So11111111111111111111111111111111111111112",
            symbol: "WSOL",
            name: "Wrapped SOL",
            programId: TOKEN_PROGRAM,
            tags: [],
            extensions: {},
          },
        }),
      ),
    ).toBeNull();
  });
});

describe("discoverRwaPairs", () => {
  afterEach(() => {
    clearRwaPairsCache();
    clearJupiterTagsCache();
    clearXstocksWhitelistCache();
    vi.restoreAllMocks();
  });

  it("filters and sorts pairs using Jupiter tags + xStocks whitelist", async () => {
    const matching = poolFixture();
    const unrelated = poolFixture({
      id: "PoolUnrelated000000000000000000000000001",
      mintA: {
        address: "So11111111111111111111111111111111111111112",
        symbol: "WSOL",
        name: "Wrapped SOL",
        programId: TOKEN_PROGRAM,
        tags: [],
        extensions: {},
      },
      mintB: {
        address: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
        symbol: "USDC",
        name: "USD Coin",
        programId: TOKEN_PROGRAM,
        tags: ["hasFreeze"],
        extensions: {},
      },
    });
    const memeCollision = poolFixture({
      id: "PoolMeme0000000000000000000000000000001",
      mintA: {
        address: MINT_C,
        symbol: "HOODx",
        name: "Robinhood xStock",
        programId: TOKEN_2022_PROGRAM_ID,
        tags: ["hasFreeze"],
        extensions: {},
      },
      mintB: {
        address: MINT_D,
        symbol: "HOOD",
        name: "foreskin",
        programId: TOKEN_PROGRAM,
        tags: [],
        extensions: {},
      },
    });
    const lowTvl = poolFixture({
      id: "PoolLowTvl00000000000000000000000000001",
      tvl: 1,
      day: { volume: 0, volumeFee: 0, feeApr: 0 },
      mintA: {
        address: "MintE1111111111111111111111111111111111111",
        symbol: "NVDAx",
        name: "NVIDIA xStock",
        programId: TOKEN_2022_PROGRAM_ID,
        tags: ["hasFreeze"],
        extensions: {},
      },
      mintB: {
        address: "MintF1111111111111111111111111111111111111",
        symbol: "NVDA",
        name: "NVDA",
        programId: TOKEN_2022_PROGRAM_ID,
        tags: ["hasFreeze"],
        extensions: {},
      },
    });

    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("api-v3.raydium.io")) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              count: 4,
              data: [matching, unrelated, memeCollision, lowTvl],
              hasNextPage: false,
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/tokens/v2/search")) {
        return new Response(
          JSON.stringify([
            { id: MINT_A, tags: ["stocks", "rwa", "xstocks"] },
            { id: MINT_B, tags: ["stocks", "rwa", "backpack"] },
            { id: MINT_C, tags: ["stocks", "rwa", "xstocks"] },
            // MINT_D intentionally untagged (meme)
            { id: "MintE1111111111111111111111111111111111111", tags: ["stocks", "rwa"] },
            { id: "MintF1111111111111111111111111111111111111", tags: ["stocks", "rwa"] },
          ]),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("api.xstocks.fi")) {
        return new Response(
          JSON.stringify({ nodes: [], page: { currentPage: 1, hasNextPage: false } }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response("not found", { status: 404 });
    });

    const result = await discoverRwaPairs({
      minTvl: 10,
      maxPages: 1,
      sortBy: "estimatedFeeApr",
      fetcher: fetcher as unknown as typeof fetch,
      bypassCache: true,
      jupiterApiKey: "test-key",
    });

    expect(result.scannedPools).toBe(4);
    expect(result.pagesFetched).toBe(1);
    expect(result.pairs).toHaveLength(1);
    expect(result.pairs[0]!.wrappedSymbol).toBe("MSTRx");
    expect(result.pairs[0]!.estimatedFeeAprPct).toBeCloseTo(91.25, 5);
    expect(result.pairs[0]!.relatedness).toBe("both-jupiter-tagged");
    expect(result.pairingRuleSummary).toMatch(/Jupiter/i);
    expect(result.pairingRuleSummary).toMatch(/xStocks/i);
    expect(result.source).toMatch(/api-v3\.raydium\.io/);
    expect(result.source).toMatch(/Jupiter/);
    expect(result.source).toMatch(/allowlist/);
    expect(result.pairingRuleSummary).toMatch(/USDC\/USDT/);
    expect(result.pairingRuleSummary).toMatch(/Orca Whirlpool allowlist/);
    expect(result.pairingRuleSummary).toMatch(/SOL\/JupSOL/);
  });

  it("merges the curated USDC/USDT pool from the scan and from the ids fallback", async () => {
    const usdcUsdt = poolFixture({
      id: USDC_USDT_CLMM_POOL_ID,
      feeRate: 0.0001,
      tvl: 50_000,
      mintA: { address: USDC_MINT, symbol: "USDC", name: "USD Coin", programId: TOKEN_PROGRAM, tags: ["hasFreeze"], extensions: {} },
      mintB: { address: USDT_MINT, symbol: "USDT", name: "USDT", programId: TOKEN_PROGRAM, tags: ["hasFreeze"], extensions: {} },
      day: { volume: 10_000, volumeFee: 1, feeApr: 0.73 },
    });
    const solHsol = poolFixture({
      id: SOL_HSOL_CLMM_POOL_ID,
      feeRate: 0.0001,
      tvl: 96_000,
      mintA: { address: NATIVE_SOL_MINT, symbol: "WSOL", name: "Wrapped SOL", programId: TOKEN_PROGRAM, tags: [], extensions: {} },
      mintB: { address: HSOL_MINT, symbol: "hSOL", name: "Helius Staked SOL", programId: TOKEN_PROGRAM, tags: [], extensions: {} },
      day: { volume: 10_000, volumeFee: 1, feeApr: 0.5 },
    });
    const cbbtcWbtc = poolFixture({
      id: CBBTC_WBTC_CLMM_POOL_ID,
      feeRate: 0.0001,
      tvl: 131_000,
      mintA: { address: CBBTC_MINT, symbol: "cbBTC", name: "Coinbase Wrapped BTC", programId: TOKEN_PROGRAM, tags: [], extensions: {} },
      mintB: { address: WBTC_PORTAL_MINT, symbol: "WBTC", name: "Wrapped BTC (Wormhole)", programId: TOKEN_PROGRAM, tags: [], extensions: {} },
      day: { volume: 10_000, volumeFee: 1, feeApr: 0.7 },
    });
    const matching = poolFixture();

    const listThenIds = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/pools/info/list")) {
        return new Response(
          JSON.stringify({ success: true, data: { count: 4, data: [matching, usdcUsdt, solHsol, cbbtcWbtc], hasNextPage: false } }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/pools/info/ids")) {
        return new Response("should not fetch ids when the scan already found the pool", { status: 500 });
      }
      if (url.includes("/tokens/v2/search")) {
        return new Response(
          JSON.stringify([
            { id: MINT_A, tags: ["stocks", "rwa", "xstocks"] },
            { id: MINT_B, tags: ["stocks", "rwa", "backpack"] },
          ]),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("api.xstocks.fi")) {
        return new Response(JSON.stringify({ nodes: [], page: { currentPage: 1, hasNextPage: false } }), { status: 200 });
      }
      return new Response("not found", { status: 404 });
    });

    const fromScan = await discoverRwaPairs({
      minTvl: 0, maxPages: 1, sortBy: "tvl", fetcher: listThenIds as unknown as typeof fetch, bypassCache: true, jupiterApiKey: "test-key",
    });
    expect(fromScan.pairs.map((row) => row.poolAddress)).toEqual([CBBTC_WBTC_CLMM_POOL_ID, SOL_HSOL_CLMM_POOL_ID, USDC_USDT_CLMM_POOL_ID, matching.id]);
    expect(fromScan.pairs.find((row) => row.poolAddress === USDC_USDT_CLMM_POOL_ID)!.wrapKind).toBe("stable");
    expect(fromScan.pairs.find((row) => row.poolAddress === SOL_HSOL_CLMM_POOL_ID)!.wrapKind).toBe("lst");
    expect(fromScan.pairs.find((row) => row.poolAddress === CBBTC_WBTC_CLMM_POOL_ID)!.wrapKind).toBe("same-asset");
    expect(listThenIds.mock.calls.some((call) => String(call[0]).includes("/pools/info/ids"))).toBe(false);

    const idsFallback = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/pools/info/list")) {
        return new Response(
          JSON.stringify({ success: true, data: { count: 1, data: [matching], hasNextPage: false } }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/pools/info/ids")) {
        expect(url).toContain(USDC_USDT_CLMM_POOL_ID);
        expect(url).toContain(SOL_HSOL_CLMM_POOL_ID);
        expect(url).toContain(CBBTC_WBTC_CLMM_POOL_ID);
        return new Response(JSON.stringify({ success: true, data: [usdcUsdt, solHsol, cbbtcWbtc] }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      if (url.includes("/tokens/v2/search")) {
        return new Response(
          JSON.stringify([
            { id: MINT_A, tags: ["stocks", "rwa", "xstocks"] },
            { id: MINT_B, tags: ["stocks", "rwa", "backpack"] },
          ]),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("api.xstocks.fi")) {
        return new Response(JSON.stringify({ nodes: [], page: { currentPage: 1, hasNextPage: false } }), { status: 200 });
      }
      return new Response("not found", { status: 404 });
    });

    const fromIds = await discoverRwaPairs({
      minTvl: 0, maxPages: 1, sortBy: "tvl", fetcher: idsFallback as unknown as typeof fetch, bypassCache: true, jupiterApiKey: "test-key",
    });
    expect(fromIds.pairs.map((row) => row.poolAddress)).toEqual([CBBTC_WBTC_CLMM_POOL_ID, SOL_HSOL_CLMM_POOL_ID, USDC_USDT_CLMM_POOL_ID, matching.id]);
    expect(fromIds.pairs.find((row) => row.poolAddress === USDC_USDT_CLMM_POOL_ID)!.relatedness).toBe("allowlisted");
    expect(fromIds.pairs.find((row) => row.poolAddress === CBBTC_WBTC_CLMM_POOL_ID)!.wrapKind).toBe("same-asset");
  });

  it("returns null from getCachedRwaPairs when cache is empty", () => {
    const cached = getCachedRwaPairs(0, 10, "estimatedFeeApr");
    expect(cached).toBeNull();
  });

  it("returns cached data with metadata when cache exists and is fresh", async () => {
    const matching = poolFixture();
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("api-v3.raydium.io")) {
        return new Response(
          JSON.stringify({
            success: true,
            data: { count: 1, data: [matching], hasNextPage: false },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/tokens/v2/search")) {
        return new Response(
          JSON.stringify([
            { id: MINT_A, tags: ["stocks", "rwa", "xstocks"] },
            { id: MINT_B, tags: ["stocks", "rwa", "backpack"] },
          ]),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("api.xstocks.fi")) {
        return new Response(
          JSON.stringify({ nodes: [], page: { currentPage: 1, hasNextPage: false } }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response("not found", { status: 404 });
    });

    // First call populates cache
    await discoverRwaPairs({
      minTvl: 0,
      maxPages: 10,
      sortBy: "estimatedFeeApr",
      fetcher: fetcher as unknown as typeof fetch,
      jupiterApiKey: "test-key",
    });

    // Second call should return cached data
    const cached = getCachedRwaPairs(0, 10, "estimatedFeeApr");
    expect(cached).not.toBeNull();
    expect(cached!.cacheHit).toBe(true);
    expect(cached!.cachedAt).toBeDefined();
    expect(cached!.stale).toBe(false);
    expect(cached!.ageSeconds).toBeGreaterThanOrEqual(0);
    expect(cached!.ageSeconds).toBeLessThan(60);
    expect(cached!.pairs).toHaveLength(1);
  });

  it("marks cached data as stale when age exceeds 1 hour", async () => {
    const matching = poolFixture();
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("api-v3.raydium.io")) {
        return new Response(
          JSON.stringify({
            success: true,
            data: { count: 1, data: [matching], hasNextPage: false },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/tokens/v2/search")) {
        return new Response(
          JSON.stringify([
            { id: MINT_A, tags: ["stocks", "rwa", "xstocks"] },
            { id: MINT_B, tags: ["stocks", "rwa", "backpack"] },
          ]),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("api.xstocks.fi")) {
        return new Response(
          JSON.stringify({ nodes: [], page: { currentPage: 1, hasNextPage: false } }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response("not found", { status: 404 });
    });

    // Populate cache
    await discoverRwaPairs({
      minTvl: 0,
      maxPages: 10,
      sortBy: "estimatedFeeApr",
      fetcher: fetcher as unknown as typeof fetch,
      jupiterApiKey: "test-key",
    });

    // Mock Date.now to simulate 2 hours passing
    const realNow = Date.now;
    const originalTime = realNow();
    vi.spyOn(Date, "now").mockImplementation(() => originalTime + 2 * 3_600_000);

    const cached = getCachedRwaPairs(0, 10, "estimatedFeeApr");
    expect(cached).not.toBeNull();
    expect(cached!.stale).toBe(true);
    expect(cached!.ageSeconds).toBeGreaterThanOrEqual(7200);
    expect(cached!.pairs).toHaveLength(1);

    Date.now = realNow;
  });

  it("prevents stampedes by reusing in-flight refresh promises", async () => {
    const matching = poolFixture();
    let fetchCallCount = 0;
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("api-v3.raydium.io/pools/info/list") || url.includes("api-v3.raydium.io") && url.includes("poolType=concentrated")) {
        fetchCallCount += 1;
        // Simulate slow network
        await new Promise((resolve) => setTimeout(resolve, 100));
        return new Response(
          JSON.stringify({
            success: true,
            data: { count: 1, data: [matching], hasNextPage: false },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/tokens/v2/search")) {
        return new Response(
          JSON.stringify([
            { id: MINT_A, tags: ["stocks", "rwa", "xstocks"] },
            { id: MINT_B, tags: ["stocks", "rwa", "backpack"] },
          ]),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("api.xstocks.fi")) {
        return new Response(
          JSON.stringify({ nodes: [], page: { currentPage: 1, hasNextPage: false } }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response("not found", { status: 404 });
    });

    // Start three concurrent requests with the same params
    const [result1, result2, result3] = await Promise.all([
      discoverRwaPairs({
        minTvl: 0,
        maxPages: 10,
        sortBy: "estimatedFeeApr",
        fetcher: fetcher as unknown as typeof fetch,
        jupiterApiKey: "test-key",
      }),
      discoverRwaPairs({
        minTvl: 0,
        maxPages: 10,
        sortBy: "estimatedFeeApr",
        fetcher: fetcher as unknown as typeof fetch,
        jupiterApiKey: "test-key",
      }),
      discoverRwaPairs({
        minTvl: 0,
        maxPages: 10,
        sortBy: "estimatedFeeApr",
        fetcher: fetcher as unknown as typeof fetch,
        jupiterApiKey: "test-key",
      }),
    ]);

    // All should return the same result
    expect(result1.pairs).toHaveLength(1);
    expect(result2.pairs).toHaveLength(1);
    expect(result3.pairs).toHaveLength(1);

    // But Raydium API should only be called once (stampede prevented)
    expect(fetchCallCount).toBe(1);
  });
});

describe("applyOnchainFreezeRisk (Raydium rows)", () => {
  afterEach(() => { freezeMock.read.mockReset(); freezeMock.read.mockResolvedValue(new Map()); });
  const qualifiers = {
    jupiterTagsByMint: new Map([[MINT_A, ["stocks"]], [MINT_B, ["stocks"]]]),
    xstocksMints: new Set<string>(),
  };
  const row = () => parseRaydiumPoolAsRwaPair(poolFixture(), qualifiers)!;

  it("uses the mints' on-chain freeze authority over Raydium tags", async () => {
    const base = row();
    expect(base.freezeRiskA).toBe(true); // hasFreeze tag
    freezeMock.read.mockResolvedValueOnce(new Map([[MINT_A, false], [MINT_B, true]]));
    const { pairs, source } = await applyOnchainFreezeRisk([base], {} as never);
    expect(source).toBe("onchain");
    expect(pairs[0]).toMatchObject({ freezeRiskA: false, freezeRiskB: true, freezeRisk: true });
    expect(freezeMock.read).toHaveBeenCalledWith({}, [MINT_A, MINT_B]);
  });

  it("keeps the tag value for mints the chain read did not resolve", async () => {
    const base = row();
    freezeMock.read.mockResolvedValueOnce(new Map([[MINT_B, false]]));
    const { pairs, source } = await applyOnchainFreezeRisk([base], {} as never);
    expect(source).toBe("mixed");
    expect(pairs[0]).toMatchObject({ freezeRiskA: base.freezeRiskA, freezeRiskB: false });
  });

  it("falls back to tags when the RPC fails, and skips the read when connection is null", async () => {
    const base = row();
    freezeMock.read.mockRejectedValueOnce(new Error("rpc down"));
    const failed = await applyOnchainFreezeRisk([base], {} as never);
    expect(failed.source).toBe("tags");
    expect(failed.pairs[0]).toMatchObject({ freezeRiskA: base.freezeRiskA, freezeRiskB: base.freezeRiskB, freezeRisk: base.freezeRisk });
    freezeMock.read.mockClear();
    const skipped = await applyOnchainFreezeRisk([base], null);
    expect(skipped.source).toBe("tags");
    expect(freezeMock.read).not.toHaveBeenCalled();
  });

  it("flags a pool blocked by a paused / transfer-fee / frozen mint, never by a freeze authority alone", async () => {
    const base = row();
    freezeMock.read.mockResolvedValueOnce(new Map([[MINT_A, true], [MINT_B, false]]));
    const free = await applyOnchainFreezeRisk([base], {} as never);
    expect(free.pairs[0]!.blocked).toBeUndefined();
    expect("blocked" in free.pairs[0]!).toBe(false); // unblocked rows serialize exactly as before
    freezeMock.read.mockResolvedValueOnce(new Map([
      [MINT_A, { freezeAuthority: true, blockReasons: ["transfer_fee"] }],
      [MINT_B, { freezeAuthority: false, blockReasons: ["paused", "transfer_fee"] }],
    ]));
    const blocked = await applyOnchainFreezeRisk([base], {} as never);
    expect(blocked.pairs[0]).toMatchObject({ freezeRiskA: true, freezeRiskB: false,
      blocked: { reasons: ["paused", "transfer_fee"], mints: [MINT_A, MINT_B] } });
    expect(listablePairs(blocked.pairs)).toEqual([]);
    expect(listablePairs(free.pairs)).toEqual(free.pairs);
  });

  it("marks a pool whose mint uses a balance multiplier as not supported yet: still listed, not blocked (NVDAx FjUo…KKS)", async () => {
    const base = row();
    freezeMock.read.mockResolvedValueOnce(new Map([
      [MINT_A, { freezeAuthority: false, blockReasons: [], unsupported: ["ScaledUiAmount multiplier not 1"] }],
      [MINT_B, { freezeAuthority: false, blockReasons: [], unsupported: [] }],
    ]));
    const flagged = await applyOnchainFreezeRisk([base], {} as never);
    expect(flagged.pairs[0]).toMatchObject({ unsupported: { issues: ["ScaledUiAmount multiplier not 1"], mints: [MINT_A] } });
    expect(flagged.pairs[0]!.blocked).toBeUndefined();
    expect(listablePairs(flagged.pairs)).toEqual(flagged.pairs);
    // Both mints read fine later: the flag is cleared; one mint unread keeps it.
    freezeMock.read.mockResolvedValueOnce(new Map([[MINT_A, false], [MINT_B, false]]));
    expect("unsupported" in (await applyOnchainFreezeRisk(flagged.pairs, {} as never)).pairs[0]!).toBe(false);
    freezeMock.read.mockResolvedValueOnce(new Map([[MINT_B, false]]));
    expect((await applyOnchainFreezeRisk(flagged.pairs, {} as never)).pairs[0]!.unsupported).toEqual(flagged.pairs[0]!.unsupported);
  });

  it("stores the complete ScaledUiAmount schedule next to the effective multiplier (SNDKx 1 → 8 at 2026-11-20 09:30Z)", async () => {
    const sndkx = { multiplier: 1, newMultiplier: 8, newMultiplierEffectiveTimestamp: 1_795_167_000 };
    const safetyA = { freezeAuthority: true, blockReasons: [], unsupported: [], scaledUiMultiplier: 8, scaledUiConfig: sndkx };
    freezeMock.read.mockResolvedValueOnce(new Map<string, boolean | { freezeAuthority: boolean; blockReasons: string[] }>([[MINT_A, safetyA], [MINT_B, false]]));
    const { pairs } = await applyOnchainFreezeRisk([row()], {} as never);
    expect(pairs[0]).toMatchObject({ multiplierA: 8, scaledUiConfigA: sndkx });
    expect(pairs[0]).not.toHaveProperty("scaledUiConfigB");
    expect(JSON.parse(JSON.stringify(pairs[0])).scaledUiConfigA).toEqual(sndkx);   // a JSON snapshot field, no migration
  });

  it("adds the multiplier part to a Meteora row's TVL from the same mint read; Raydium rows keep theirs (X3-7)", async () => {
    const nvdax = { multiplier: 1.000918, newMultiplier: 1.001701196801074, newMultiplierEffectiveTimestamp: 1_789_000_200 };
    const meteora = { ...row(), protocol: "meteora-dlmm", tvlUsd: 39_347.15, fees24hUsd: 50,
      tvlSides: { amountA: 90.63, amountB: 218.23, sharePriceUsdA: 127.41, sharePriceUsdB: 127.61 } } as RwaPairRow;
    const safety = new Map<string, boolean | { freezeAuthority: boolean; blockReasons: string[] }>([
      [MINT_A, { freezeAuthority: false, blockReasons: [], unsupported: [], scaledUiKnown: true } as never],
      [MINT_B, { freezeAuthority: false, blockReasons: [], unsupported: [], scaledUiKnown: true,
        scaledUiMultiplier: 1.001701196801074, scaledUiConfig: nvdax } as never],
    ]);
    freezeMock.read.mockResolvedValueOnce(safety);
    const [corrected] = (await applyOnchainFreezeRisk([meteora], {} as never)).pairs;
    expect(corrected!.tvlUsd).toBeCloseTo(39_347.15 + 218.23 * 0.001701196801074 * 127.61, 6);
    expect(corrected!.tvlScaledUi).toEqual({ status: "corrected", sourceTvlUsd: 39_347.15, mintsRead: true });
    expect(corrected!.estimatedFeeAprPct).toBeCloseTo(50 / corrected!.tvlUsd! * 365 * 100, 9);
    // RPC miss on one mint: published TVL kept, marked unverified (never treated as 1).
    freezeMock.read.mockResolvedValueOnce(new Map([[MINT_A, { freezeAuthority: false, blockReasons: [], unsupported: [], scaledUiKnown: true } as never]]));
    const [unread] = (await applyOnchainFreezeRisk([meteora], {} as never)).pairs;
    expect(unread).toMatchObject({ tvlUsd: 39_347.15, tvlScaledUi: { status: "unverified", mintsRead: false, reason: "multiplier-unknown" } });
    // A Raydium row with the same inputs is used as published (descriptor flag absent).
    freezeMock.read.mockResolvedValueOnce(safety);
    const raydium = { ...meteora, protocol: "raydium-clmm" } as RwaPairRow;
    const [kept] = (await applyOnchainFreezeRisk([raydium], {} as never)).pairs;
    expect(kept!.tvlUsd).toBe(39_347.15);
    expect(kept).not.toHaveProperty("tvlScaledUi");
  });

  it("uses a mint read the caller already made and reads nothing itself (X3-8)", async () => {
    const meteora = { ...row(), protocol: "meteora-dlmm", tvlUsd: 1_000, fees24hUsd: 1,
      tvlSides: { amountA: 5, amountB: 5, sharePriceUsdA: 100, sharePriceUsdB: 100 } } as RwaPairRow;
    const given = new Map([
      [MINT_A, { freezeAuthority: false, blockReasons: [], unsupported: [], scaledUiKnown: true as const, scaledUiMultiplier: 8, scaledUiConfig: { multiplier: 8, newMultiplier: 8 } }],
      [MINT_B, { freezeAuthority: false, blockReasons: [], unsupported: [], scaledUiKnown: true as const }],
    ]);
    freezeMock.read.mockClear();
    const [out] = (await applyOnchainFreezeRisk([meteora], {} as never, given)).pairs;
    expect(freezeMock.read).not.toHaveBeenCalled();
    expect(out).toMatchObject({ tvlUsd: 1_000 + 5 * 7 * 100, multiplierA: 8, tvlScaledUi: { status: "corrected", sourceTvlUsd: 1_000 } });
  });

  it("blockOf: unknown mints (RPC miss) do not block; reasons keep a fixed order", () => {
    expect(blockOf([[MINT_A, undefined], [MINT_B, undefined]])).toBeUndefined();
    expect(blockOf([[MINT_A, { freezeAuthority: true, blockReasons: [], unsupported: [] }], [MINT_B, undefined]])).toBeUndefined();
    expect(blockOf([[MINT_A, { freezeAuthority: false, blockReasons: ["frozen"], unsupported: [] }], [MINT_B, { freezeAuthority: false, blockReasons: ["paused"], unsupported: [] }]]))
      .toEqual({ reasons: ["paused", "frozen"], mints: [MINT_A, MINT_B] });
  });

  it("discoverRwaPairs applies the chain read to discovered rows", async () => {
    clearRwaPairsCache();
    freezeMock.read.mockImplementation(async (_c: unknown, mints: string[]) => new Map(mints.map((mint) => [mint, false])));
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("api-v3.raydium.io")) {
        return new Response(JSON.stringify({ success: true, data: { data: [poolFixture()], hasNextPage: false } }), { status: 200 });
      }
      if (url.includes("jup.ag")) {
        return new Response(JSON.stringify([{ id: MINT_A, tags: ["stocks"] }, { id: MINT_B, tags: ["stocks"] }]), { status: 200 });
      }
      if (url.includes("api.xstocks.fi")) {
        return new Response(JSON.stringify({ nodes: [], page: { currentPage: 1, hasNextPage: false } }), { status: 200 });
      }
      return new Response("not found", { status: 404 });
    });
    const result = await discoverRwaPairs({ maxPages: 1, fetcher: fetcher as unknown as typeof fetch, bypassCache: true, jupiterApiKey: "k", connection: {} as never });
    expect(result.pairs.length).toBeGreaterThan(0);
    expect(result.freezeRiskSource).toBe("onchain");
    expect(result.pairs.every((pair) => pair.freezeRisk === false)).toBe(true);
    expect(result.source).toMatch(/mint freeze authority/);
  });
});

describe("applyOnchainFreezeRisk LST share pricing", () => {
  afterEach(() => {
    clearHsolRateCache();
    freezeMock.read.mockReset();
    freezeMock.read.mockResolvedValue(new Map());
  });

  const TOKEN_PROGRAM_ID = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";

  function stakePoolAccount(totalLamports: bigint, poolTokenSupply: bigint) {
    const data = Buffer.alloc(STAKE_POOL_MIN_LEN);
    data.set(new PublicKey(HSOL_MINT).toBytes(), STAKE_POOL_MINT_OFFSET);
    data.set(new PublicKey(TOKEN_PROGRAM_ID).toBytes(), STAKE_POOL_TOKEN_PROGRAM_OFFSET);
    data.writeBigUInt64LE(totalLamports, STAKE_POOL_TOTAL_LAMPORTS_OFFSET);
    data.writeBigUInt64LE(poolTokenSupply, STAKE_POOL_TOKEN_SUPPLY_OFFSET);
    return { data, owner: new PublicKey(HSOL_STAKE_POOL_PROGRAM), executable: false, lamports: 1, rentEpoch: 0 };
  }

  const row = {
    poolAddress: SOL_HSOL_CLMM_POOL_ID,
    protocol: "raydium-clmm" as const,
    mintA: NATIVE_SOL_MINT,
    mintB: HSOL_MINT,
    symbolA: "SOL",
    symbolB: "hSOL",
    nameA: "SOL",
    nameB: "hSOL",
    baseSymbol: "SOL",
    wrappedSymbol: "SOL",
    plainSymbol: "hSOL",
    wrapKind: "lst" as const,
    relatedness: "allowlisted" as const,
    qualificationA: "allowlist" as const,
    qualificationB: "allowlist" as const,
    preferredTags: false,
    jupiterTagsA: [],
    jupiterTagsB: [],
    feeRate: 0.0001,
    feeTierBps: 1,
    tvlUsd: 26_400,
    reserveAmounts: { amountA: 100, amountB: 100 },
    volume24hUsd: 1_000,
    fees24hUsd: 10,
    raydiumFeeApr24h: null,
    estimatedFeeAprPct: 10,
    estimatedFeeAprLabel: "est",
    token2022A: false,
    token2022B: false,
    freezeRiskA: false,
    freezeRiskB: false,
    freezeRisk: false,
  };

  const mintSafety = new Map([
    [NATIVE_SOL_MINT, { freezeAuthority: false, blockReasons: [] as string[], scaledUiKnown: true as const }],
    [HSOL_MINT, { freezeAuthority: false, blockReasons: [] as string[], scaledUiKnown: true as const }],
  ]);

  it("attaches the official rate once, prices shares in SOL units, and does not cache a miss", async () => {
    const connection = {
      getAccountInfo: async (key: { toBase58: () => string }) => {
        expect(key.toBase58()).toBe(HSOL_STAKE_POOL);
        return stakePoolAccount(12n * 10n ** 14n, 10n * 10n ** 14n);
      },
    };
    const { pairs } = await applyOnchainFreezeRisk([row] as never, connection as never, mintSafety as never);
    expect(pairs[0]!.lstSolPerHsol).toBeCloseTo(1.2, 10);
    expect(pairs[0]!.fairPriceBPerA).toBeCloseTo(1 / 1.2, 10);
    // 100 SOL + 100 hSOL × 1.2 = 220; 26400 / 220 = 120 (not 132).
    expect(pairs[0]!.usdPerShare).toBeCloseTo(120, 10);
  });

  it("omits usdPerShare when the official rate cannot be read, rather than pricing 1:1", async () => {
    const { pairs } = await applyOnchainFreezeRisk([row] as never, null, mintSafety as never);
    expect(pairs[0]!.usdPerShare).toBeUndefined();
    expect(pairs[0]!.fairPriceBPerA).toBeUndefined();
  });
});

describe("cbBTC/WBTC curated pool pricing", () => {
  const row = {
    poolAddress: CBBTC_WBTC_CLMM_POOL_ID,
    protocol: "raydium-clmm" as const,
    mintA: CBBTC_MINT,
    mintB: WBTC_PORTAL_MINT,
    symbolA: "cbBTC",
    symbolB: "WBTC",
    nameA: "Coinbase Wrapped BTC",
    nameB: "Wrapped BTC (Wormhole)",
    baseSymbol: "BTC",
    wrappedSymbol: "cbBTC",
    plainSymbol: "WBTC",
    wrapKind: "same-asset" as const,
    relatedness: "allowlisted" as const,
    qualificationA: "allowlist" as const,
    qualificationB: "allowlist" as const,
    preferredTags: false,
    jupiterTagsA: [],
    jupiterTagsB: [],
    feeRate: 0.0001,
    feeTierBps: 1,
    tvlUsd: 120_000,
    reserveAmounts: { amountA: 1, amountB: 1 },
    volume24hUsd: 24_000,
    fees24hUsd: 2.4,
    raydiumFeeApr24h: null,
    estimatedFeeAprPct: 1,
    estimatedFeeAprLabel: "est",
    token2022A: false,
    token2022B: false,
    freezeRiskA: false,
    freezeRiskB: false,
    freezeRisk: false,
  };
  const mintSafety = new Map([
    [CBBTC_MINT, { freezeAuthority: true, blockReasons: [] as string[], scaledUiKnown: true as const }],
    [WBTC_PORTAL_MINT, { freezeAuthority: false, blockReasons: [] as string[], scaledUiKnown: true as const }],
  ]);

  it("sets no fair price and no LST rate, reads no stake pool, and prices a share 1:1 from the reserves", async () => {
    const getAccountInfo = vi.fn();
    const { pairs } = await applyOnchainFreezeRisk([row] as never, { getAccountInfo } as never, mintSafety as never);
    expect(getAccountInfo).not.toHaveBeenCalled();
    expect(pairs[0]!.fairPriceBPerA).toBeUndefined();
    expect(pairs[0]!.lstSolPerHsol).toBeUndefined();
    // 1 cbBTC + 1 WBTC = 2 BTC; 120000 / 2 = 60000 per BTC.
    expect(pairs[0]!.usdPerShare).toBeCloseTo(60_000, 10);
    // cbBTC's mint keeps a freeze authority: listed, flagged, never blocked.
    expect(pairs[0]!.freezeRiskA).toBe(true);
    expect(pairs[0]!.blocked).toBeUndefined();
  });
});
