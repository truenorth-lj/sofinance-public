import { describe, expect, it } from "vitest";
import { CBBTC_MINT, WBTC_NATIVE_MINT, WBTC_PORTAL_MINT } from "@/lib/rwa-allowlist";
import { UNIV4_RHC_ALLOWLISTED_POOLS } from "@sofinance/engine/protocols/uniswap-v4/constants";
import { rhcPairLabel, rhcPool, rhcPoolView, solanaPool, type RhcPoolSummary, type SolanaPoolRow } from "./rows";

const row: SolanaPoolRow = {
  poolAddress: "pool1", mintA: "mA", mintB: "mB", symbolA: "SPCXx", symbolB: "SPCX", nameA: "SpaceX xStock", nameB: "SpaceX",
  wrappedSymbol: "SPCXx", plainSymbol: "SPCX", feeTierBps: 25, tvlUsd: 1, volume24hUsd: 2, estimatedFeeAprPct: 3,
  token2022A: true, token2022B: false, freezeRisk: true,
};
const spec = UNIV4_RHC_ALLOWLISTED_POOLS[0]!;
const summary = (over: Partial<RhcPoolSummary> = {}): RhcPoolSummary => ({
  poolId: spec.poolId, status: "listed", tick: 10, price: 1.01,
  estimatedApr: { tvlUsd: 5000, volume24hUsd: 700, estimatedPoolFeeAprPct: 12 } as RhcPoolSummary["estimatedApr"],
  warnings: [], token0: { name: "SpaceX", symbol: "SPCX" }, token1: { name: "SpaceX Ondo", symbol: "SPCXon" }, ...over,
});

describe("solanaPool", () => {
  it("maps a Raydium row; freeze / Token-2022 flags are not carried into the list", () => {
    const p = solanaPool(row);
    expect(p).toMatchObject({ key: "solana:pool1", chain: "solana", protocol: "raydium-clmm", pairLabel: "SPCXx/SPCX", poolFeeApr24hPct: 3 });
    expect(p).not.toHaveProperty("risks");
  });
  it("keeps the Orca / Meteora protocol from /api/protocol-pools", () => {
    expect(solanaPool({ ...row, protocol: "meteora-dlmm" }).protocol).toBe("meteora-dlmm");
    expect(solanaPool({ ...row, protocol: "something-else" }).protocol).toBe("raydium-clmm");
  });
  it("names the two WBTC mints apart by mint address although both rows say WBTC", () => {
    const btc = { ...row, protocol: "orca-whirlpool", mintA: CBBTC_MINT, symbolA: "cbBTC", nameA: "Coinbase Wrapped BTC", symbolB: "WBTC", nameB: "Wrapped BTC", wrappedSymbol: "cbBTC", plainSymbol: "WBTC" };
    const wormhole = solanaPool({ ...btc, poolAddress: "w", mintB: WBTC_PORTAL_MINT });
    const native = solanaPool({ ...btc, poolAddress: "n", mintB: WBTC_NATIVE_MINT });
    expect(wormhole.pairLabel).toBe(native.pairLabel);
    expect(wormhole.nameB).toBe("Wrapped BTC (Wormhole)");
    expect(native.nameB).toBe("Wrapped BTC (BitGo native)");
    expect(wormhole.mintB).not.toBe(native.mintB);
    expect(wormhole.key).not.toBe(native.key);
    // A mint outside the curated names keeps the name the pool row came with.
    expect(solanaPool(row).nameA).toBe("SpaceX xStock");
  });
});

describe("rhcPool", () => {
  it("maps the allowlisted SPCX/SPCXon pool on Robinhood Chain", () => {
    expect(rhcPool(summary())).toMatchObject({
      chain: "robinhood", protocol: "uniswap-v4-rhc", pairLabel: "SPCX/SPCXon", tvlUsd: 5000, volume24hUsd: 700, poolFeeApr24hPct: 12,
    });
    expect(rhcPool(summary())!.feeTierBps).toBeNull();
  });
  it("shows the live DEX pool fee the APR model uses, and keeps — when that fee is missing", () => {
    const withFee = rhcPool(summary({
      estimatedApr: { tvlUsd: 5000, volume24hUsd: 700, estimatedPoolFeeAprPct: 12, feeRatePct: 0.00505 } as RhcPoolSummary["estimatedApr"],
    }))!;
    expect(withFee.feeTierBps).toBeCloseTo(0.505, 6);
    expect(withFee.adaptiveFee).toBe(true);
    expect(rhcPool(summary())!.feeTierBps).toBeNull();
    expect(rhcPool(summary())!.adaptiveFee).toBeUndefined();
  });
  it("lists every pair as Robinhood token / Ondo token, also when the pool's currency0 is the Ondo token", () => {
    const mstr = UNIV4_RHC_ALLOWLISTED_POOLS.find((pool) => pool.currency1.symbol === "MSTR")!;
    expect(mstr.currency0.issuer).toBe("ondo");
    const pool = rhcPool(summary({ poolId: mstr.poolId }))!;
    expect(pool).toMatchObject({ pairLabel: "MSTR/MSTRon", symbolA: "MSTR", symbolB: "MSTRon" });
    expect(pool.mintA.toLowerCase()).toBe(mstr.currency1.address.toLowerCase());
    expect(rhcPairLabel(mstr.poolId, " / ")).toBe("MSTR / MSTRon");
    const labels = UNIV4_RHC_ALLOWLISTED_POOLS.map((spec) => rhcPairLabel(spec.poolId));
    expect(labels).toEqual(expect.arrayContaining(["AAPL/AAPLon", "TSLA/TSLAon", "MSTR/MSTRon"]));
    expect(labels.every((label) => /^([A-Z]+)\/\1on$/.test(label ?? ""))).toBe(true);
    expect(rhcPairLabel("0xdead")).toBeNull();
  });
  it("drops delisted and unknown pools; a pool with discovery warnings stays listed", () => {
    expect(rhcPool(summary({ status: "delisted" } as Partial<RhcPoolSummary>))).toBeNull();
    expect(rhcPool(summary({ poolId: "0xdead" }))).toBeNull();
    expect(rhcPool(summary({ warnings: ["thin liquidity"] } as Partial<RhcPoolSummary>))).toMatchObject({ pairLabel: "SPCX/SPCXon" });
  });
  it("builds the open panel view from the reviewed allowlist tokens", () => {
    expect(rhcPoolView(summary())).toMatchObject({ poolId: spec.poolId, tick: 10, token0: { address: spec.currency0.address, decimals: spec.currency0.decimals } });
    expect(rhcPoolView(summary({ poolId: "0xdead" }))).toBeNull();
    // A known delisted pool still has a view so the existing panel can explain its status.
    expect(rhcPoolView(summary({ status: "delisted" }))).toMatchObject({ status: "delisted" });
    const upper = `0x${spec.poolId.slice(2).toUpperCase()}` as RhcPoolSummary["poolId"];
    expect(rhcPool(summary({ poolId: upper }))).toEqual(rhcPool(summary()));
  });
});
