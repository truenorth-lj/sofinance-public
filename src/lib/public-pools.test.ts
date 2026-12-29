import { describe, expect, it } from "vitest";
import { OPEN_RANGE_UI_PRESETS } from "@sofinance/engine/open-range-presets";
import type { HomepagePool } from "@/lib/homepage-pools";
import { parsePreviewPresetParam } from "@/lib/pool-preview-params";
import { CBBTC_MINT, WBTC_PORTAL_MINT } from "@/lib/rwa-allowlist";
import { cardPayloadWithAprs, payloadFixture } from "@/lib/range-apr/payload.fixture";
import { APR_7D_SNAPSHOT_MAX_AGE_MS } from "@/lib/rwa-freshness";
import {
  PUBLIC_POOLS_DISCLAIMER,
  PUBLIC_POOLS_FEE_TIER_NOTE,
  buildPublicPoolsFeed,
  publicPerformanceFee,
  publicPoolDeepLink,
  publicPoolDeepLinkPreset,
  publicSingleTokenDeposit,
  publishPublicApr7d,
} from "./public-pools";
import { publicPoolOgCard } from "./public-pool-og";
import { assignListedPublicPoolSlugs, isPublicBaseListedPool } from "./public-pool-pages";

const NOW = Date.parse("2026-12-01T00:00:00.000Z");

const pool = (extra: Partial<HomepagePool> & Pick<HomepagePool, "key" | "protocol" | "poolAddress" | "symbolA" | "symbolB" | "chain">): HomepagePool => ({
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

const freshPayload = () => {
  const payload = cardPayloadWithAprs({ micro: 12, tight: 18, standard: 9, wide: 4 });
  payload.freshness = {
    snapshotAt: "2026-11-30T12:00:00.000Z",
    chainObservedAt: "2026-11-30T12:00:00.000Z",
    volumeObservedAt: "2026-11-30T12:00:00.000Z",
    stale: false,
  };
  return payload;
};

describe("publishPublicApr7d", () => {
  it("publishes the highest uncapped range estimate with its preset", () => {
    const published = publishPublicApr7d(freshPayload(), "raydium-clmm", NOW);
    expect(published.apr_7d).toBe(18);
    expect(published.apr_basis).toBe("7d range estimate, tight preset");
  });

  it("returns null for both fields when the snapshot is older than 48h", () => {
    const payload = freshPayload();
    const staleNow = Date.parse(payload.freshness!.snapshotAt) + APR_7D_SNAPSHOT_MAX_AGE_MS + 1;
    expect(publishPublicApr7d(payload, "raydium-clmm", staleNow)).toEqual({ apr_7d: null, apr_basis: null });
  });

  it("does not emit a 25x-capped range number", () => {
    const payload = payloadFixture();
    payload.freshness = freshPayload().freshness;
    payload.pool = { ...payload.pool, tvlUsd: 1e9 };
    payload.published = { dayFeeApr: 1.5, weekFeeApr: 2.25 };
    const published = publishPublicApr7d(payload, "raydium-clmm", NOW);
    expect(published.apr_basis).not.toMatch(/range estimate/);
    expect(published.apr_7d).not.toBeGreaterThan(2.25);
    if (published.apr_7d !== null) {
      expect(published.apr_basis).toBe("whole-pool 7d APR");
      expect(published.apr_7d).toBe(2.25);
    } else {
      expect(published.apr_basis).toBeNull();
    }
  });
});

describe("public pools JSON feed", () => {
  const tsla = pool({
    key: "solana:tsla", chain: "solana", protocol: "raydium-clmm", poolAddress: "tsla-pool",
    symbolA: "TSLAx", symbolB: "TSLA", feeTierBps: 5,
  });
  const rhc = pool({
    key: "robinhood:tsla", chain: "robinhood", protocol: "uniswap-v4-rhc", poolAddress: "0xtsla",
    symbolA: "TSLA", symbolB: "TSLAon", feeTierBps: 0.5,
  });
  const lbtc = pool({
    key: "base:lbtc", chain: "base", protocol: "aerodrome-slipstream", poolAddress: "0xlbtc",
    symbolA: "LBTC", symbolB: "cbBTC", feeTierBps: 2.21, adaptiveFee: true, liveFee: true,
  });
  const cash = pool({
    key: "base:usdc", chain: "base", protocol: "uniswap-v3-base", poolAddress: "0xusdc",
    symbolA: "USDC", symbolB: "USDT", feeTierBps: 1,
  });
  const solWbtc = pool({
    key: "solana:btc", chain: "solana", protocol: "raydium-clmm", poolAddress: "btc-pool",
    symbolA: "cbBTC", symbolB: "WBTC",
    mintA: CBBTC_MINT, mintB: WBTC_PORTAL_MINT,
  });
  const baseWbtc = pool({
    key: "base:wbtc", chain: "base", protocol: "uniswap-v3-base", poolAddress: "0xwbtc",
    symbolA: "WBTC", symbolB: "cbBTC",
  });

  it("emits the documented schema, deep links, disclaimer and derived performance fee", () => {
    const feed = buildPublicPoolsFeed({
      pools: [tsla, rhc, lbtc, cash],
      aprByKey: {
        [tsla.key]: { apr_7d: 18, apr_basis: "7d range estimate, tight preset" },
        [rhc.key]: { apr_7d: null, apr_basis: null },
        [lbtc.key]: { apr_7d: 1.2, apr_basis: "whole-pool 7d APR" },
      },
      updatedAt: "2026-12-01T00:00:00.000Z",
    });
    expect(feed.updated_at).toBe("2026-12-01T00:00:00.000Z");
    expect(feed.fee_tier_note).toBe(PUBLIC_POOLS_FEE_TIER_NOTE);
    expect(feed.pools.map((row) => row.pool_slug).sort()).toEqual(["cbbtc-lbtc", "tsla-tslaon", "tsla-tslax"]);
    const row = feed.pools.find((item) => item.pool_slug === "tsla-tslax")!;
    expect(row).toEqual({
      pool_slug: "tsla-tslax",
      pair: "TSLAx / TSLA",
      chain: "Solana",
      venue: "Raydium CLMM",
      fee_tier_bps: 5,
      apr_7d: 18,
      apr_basis: "7d range estimate, tight preset",
      tvl_usd: 50_000,
      volume_24h_usd: 2_000,
      deep_link: "https://sofinancelab.xyz/pools/tsla-tslax?amount=100&preset=tight",
      single_token_deposit: true,
      performance_fee: 0,
      disclaimer: PUBLIC_POOLS_DISCLAIMER,
    });
    expect(feed.pools.find((item) => item.pool_slug === "cbbtc-lbtc")?.fee_tier_bps).toBe(2.21);
    expect(feed.pools.some((item) => item.pair.includes("USDC"))).toBe(false);
    expect(JSON.stringify(feed)).not.toMatch(/\bearn\b/i);
  });

  it("keeps Solana cbBTC/WBTC on its SEO slug when a Base WBTC/cbBTC pool is listed", () => {
    const slugs = assignListedPublicPoolSlugs([solWbtc, baseWbtc]);
    expect(slugs.get(solWbtc.key)).toBe("cbbtc-wbtc");
    expect(slugs.get(baseWbtc.key)).not.toBe("cbbtc-wbtc");
  });

  it("computes single_token_deposit from venue capability rather than hardcoding true", () => {
    expect(publicSingleTokenDeposit("raydium-clmm")).toBe(true);
    expect(publicSingleTokenDeposit("uniswap-v4-rhc")).toBe(true);
    expect(publicSingleTokenDeposit("aerodrome-slipstream")).toBe(true);
    expect(publicSingleTokenDeposit("not-a-dex")).toBe(false);
    expect(publicPerformanceFee("raydium-clmm")).toBe(0);
    expect(publicPerformanceFee("uniswap-v4-rhc")).toBe(0);
  });

  it("builds the PR #712 deep link", () => {
    expect(publicPoolDeepLink("ant-antx")).toBe("https://sofinancelab.xyz/pools/ant-antx?amount=100&preset=tight");
  });

  it("matches the deep-link preset to the published range APR", () => {
    const feed = buildPublicPoolsFeed({
      pools: [tsla, rhc, lbtc],
      aprByKey: {
        [tsla.key]: { apr_7d: 23.3, apr_basis: "7d range estimate, micro preset" },
        [rhc.key]: { apr_7d: null, apr_basis: null },
        [lbtc.key]: { apr_7d: 1.2, apr_basis: "whole-pool 7d APR" },
      },
      updatedAt: "2026-12-01T00:00:00.000Z",
    });
    expect(feed.pools.find((row) => row.pool_slug === "tsla-tslax")?.deep_link)
      .toBe("https://sofinancelab.xyz/pools/tsla-tslax?amount=100&preset=micro");
    expect(feed.pools.find((row) => row.pool_slug === "tsla-tslaon")?.deep_link)
      .toBe("https://sofinancelab.xyz/pools/tsla-tslaon?amount=100&preset=tight");
    expect(feed.pools.find((row) => row.pool_slug === "cbbtc-lbtc")?.deep_link)
      .toBe("https://sofinancelab.xyz/pools/cbbtc-lbtc?amount=100&preset=tight");
    expect(publicPoolDeepLink("ant-antx", undefined, "7d range estimate, standard preset"))
      .toBe("https://sofinancelab.xyz/pools/ant-antx?amount=100&preset=standard");
    for (const preset of OPEN_RANGE_UI_PRESETS) {
      expect(parsePreviewPresetParam(preset.id), preset.id).toBe(preset.id);
      expect(publicPoolDeepLinkPreset(`7d range estimate, ${preset.id} preset`)).toBe(preset.id);
    }
  });

  it("lists only same-asset Base crypto pools", () => {
    expect(isPublicBaseListedPool(lbtc)).toBe(true);
    expect(isPublicBaseListedPool(cash)).toBe(false);
    expect(isPublicBaseListedPool(pool({
      key: "base:mixed", chain: "base", protocol: "aerodrome-slipstream", poolAddress: "0xmix",
      symbolA: "LBTC", symbolB: "WETH",
    }))).toBe(false);
  });
});

describe("public pool OG card model", () => {
  it("labels the 7d APR as an estimate and falls back when APR is null", () => {
    const withApr = publicPoolOgCard({
      pool_slug: "tsla-tslax", pair: "TSLAx / TSLA", chain: "Solana", venue: "Raydium CLMM",
      fee_tier_bps: 5, apr_7d: 12.34, apr_basis: "7d range estimate, tight preset",
      tvl_usd: 50_000, volume_24h_usd: 2_000,
      deep_link: "https://sofinancelab.xyz/pools/tsla-tslax?amount=100&preset=tight",
      single_token_deposit: true, performance_fee: 0, disclaimer: PUBLIC_POOLS_DISCLAIMER,
    });
    expect(withApr.aprLabel).toBe("Est. 7d APR");
    expect(withApr.aprValue).toBe("12.34%");
    expect(withApr.aprBasis).toBe("Tight preset");
    expect(withApr.disclaimer).toBe("Fees not guaranteed");
    expect(withApr).not.toHaveProperty("performanceFee");

    const missing = publicPoolOgCard({
      pool_slug: "tsla-tslax", pair: "TSLAx / TSLA", chain: "Solana", venue: "Raydium CLMM",
      fee_tier_bps: 5, apr_7d: null, apr_basis: null,
      tvl_usd: 50_000, volume_24h_usd: 2_000,
      deep_link: "https://sofinancelab.xyz/pools/tsla-tslax?amount=100&preset=tight",
      single_token_deposit: true, performance_fee: 0, disclaimer: PUBLIC_POOLS_DISCLAIMER,
    });
    expect(missing.aprLabel).toBeNull();
    expect(missing.aprValue).toBeNull();
    expect(missing.aprBasis).toBeNull();
    expect(missing.fallbackLabel).toBe("24h volume");
    expect(missing.fallbackValue).toBe("$2.0k");
    expect(missing.disclaimer).toBe("Fees not guaranteed");
  });

  it("keeps a readable micro preset label and omits the performance fee", () => {
    const card = publicPoolOgCard({
      pool_slug: "tsla-tslax", pair: "TSLAx / TSLA", chain: "Solana", venue: "Raydium CLMM",
      fee_tier_bps: 5, apr_7d: 12.34, apr_basis: "7d range estimate, micro preset",
      tvl_usd: 50_000, volume_24h_usd: 2_000,
      deep_link: "https://sofinancelab.xyz/pools/tsla-tslax?amount=100&preset=micro",
      single_token_deposit: true, performance_fee: 0.001, disclaimer: PUBLIC_POOLS_DISCLAIMER,
    });
    expect(card.aprBasis).toBe("Micro preset");
    expect(card.disclaimer).toBe("Fees not guaranteed");
    expect(card).not.toHaveProperty("performanceFee");
  });
});
