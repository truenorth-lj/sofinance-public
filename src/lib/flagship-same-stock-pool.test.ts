import { describe, expect, it } from "vitest";
import type { HomepagePool, HomepagePoolsSnapshot } from "@/lib/homepage-pools";
import { CBBTC_MINT, USDC_MINT, USDT_MINT, WBTC_PORTAL_MINT } from "@/lib/rwa-allowlist";
import { assignPublicPoolSlugs } from "@/lib/public-pool-pages";
import { publicPoolPath } from "@/lib/public-urls";
import {
  CONVERSION_PREVIEW,
  FLAGSHIP_SAME_STOCK_POOL_ADDRESS,
  conversionPoolPreviewHref,
  flagshipSameStockPoolPath,
  highestTvlSameStockPool,
} from "./flagship-same-stock-pool";

const pool = (extra: Partial<HomepagePool> & Pick<HomepagePool, "key" | "protocol" | "poolAddress" | "symbolA" | "symbolB">): HomepagePool => ({
  chain: "solana",
  pairLabel: `${extra.symbolA}/${extra.symbolB}`,
  nameA: extra.symbolA,
  nameB: extra.symbolB,
  mintA: `${extra.symbolA}-mint`,
  mintB: `${extra.symbolB}-mint`,
  feeTierBps: 25,
  tvlUsd: 50_000,
  volume24hUsd: 2_000,
  poolFeeApr24hPct: 12,
  ...extra,
});

const snapshot = (pools: HomepagePool[]): HomepagePoolsSnapshot => ({ pools, apr7d: {}, updated: [] });

describe("flagship same-stock pool", () => {
  it("picks the highest-TVL same-stock pool and ignores stables and BTC wraps", () => {
    const tsla = pool({ key: "solana:tsla", protocol: "raydium-clmm", poolAddress: "tsla", symbolA: "TSLAx", symbolB: "TSLA", tvlUsd: 80_000 });
    const spcx = pool({ key: "solana:spcx", protocol: "raydium-clmm", poolAddress: "spcx", symbolA: "SPCXx", symbolB: "SPCX", tvlUsd: 200_000 });
    const stables = pool({ key: "solana:usdc", protocol: "raydium-clmm", poolAddress: "usdc", symbolA: "USDC", symbolB: "USDT", mintA: USDC_MINT, mintB: USDT_MINT, tvlUsd: 9_000_000 });
    const btc = pool({ key: "solana:btc", protocol: "orca-whirlpool", poolAddress: "btc", symbolA: "cbBTC", symbolB: "WBTC", mintA: CBBTC_MINT, mintB: WBTC_PORTAL_MINT, tvlUsd: 5_000_000 });
    const rhc = pool({ key: "robinhood:meta", chain: "robinhood", protocol: "uniswap-v4-rhc", poolAddress: "0xmeta", symbolA: "META", symbolB: "METAon", tvlUsd: 900_000 });
    const data = snapshot([tsla, spcx, stables, btc, rhc]);
    expect(highestTvlSameStockPool(data)?.key).toBe("solana:spcx");
    const path = flagshipSameStockPoolPath(data);
    expect(path).toBe(publicPoolPath(assignPublicPoolSlugs(data.pools).get("solana:spcx")!));
    expect(conversionPoolPreviewHref(data)).toBe(`${path}?amount=${CONVERSION_PREVIEW.amount}&preset=${CONVERSION_PREVIEW.preset}`);
  });

  it("falls back to the pinned Raydium SPCX 1 bps slug from assignPublicPoolSlugs when the snapshot is missing", () => {
    const href = conversionPoolPreviewHref(null);
    expect(href).toBe("/pools/spcx-spcxx-raydium-1bps?amount=100&preset=tight");
    expect(flagshipSameStockPoolPath(null)).toBe("/pools/spcx-spcxx-raydium-1bps");
    const siblings = [
      pool({ key: `solana:${FLAGSHIP_SAME_STOCK_POOL_ADDRESS}`, protocol: "raydium-clmm", poolAddress: FLAGSHIP_SAME_STOCK_POOL_ADDRESS, symbolA: "SPCX", symbolB: "SPCXx", feeTierBps: 1 }),
      pool({ key: "solana:3ofY6ksvi5m2wRfKmYebCm4EoCWbciWgimaiieeL36hW", protocol: "raydium-clmm", poolAddress: "3ofY6ksvi5m2wRfKmYebCm4EoCWbciWgimaiieeL36hW", symbolA: "SPCX", symbolB: "SPCXx", feeTierBps: 5 }),
    ];
    expect(assignPublicPoolSlugs(siblings).get(`solana:${FLAGSHIP_SAME_STOCK_POOL_ADDRESS}`)).toBe("spcx-spcxx-raydium-1bps");
  });
});
