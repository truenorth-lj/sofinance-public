import type { HomepagePool, HomepagePoolsSnapshot } from "@/lib/homepage-pools";
import { isSameStockPool } from "@/lib/pool-metrics/same-stock-pair";
import { assignPublicPoolSlugs, seoPublicPools } from "@/lib/public-pool-pages";
import { publicPoolPath } from "@/lib/public-urls";
import { appendPoolPreviewParams } from "@/lib/pool-preview-params";
import { poolSupportsCalculator } from "@/lib/unified-pools/plan-support";

/**
 * Raydium CLMM SPCX/SPCXx 1 bps. Listed in the Solana discovery golden set and used as the
 * conversion-preview fallback when a snapshot is missing, so blog / homepage CTAs still resolve
 * through `assignPublicPoolSlugs` instead of a hand-written slug.
 */
export const FLAGSHIP_SAME_STOCK_POOL_ADDRESS = "DUzBLHZ5RZdftPuWVijsvjupndogRM1adGJpsR7YTJro";

/** Conversion preview defaults used by the homepage and flagship blog CTAs. */
export const CONVERSION_PREVIEW = { amount: "100", preset: "tight" } as const;

/** The five #704 flagship articles whose CTA now opens the conversion preview. */
export const FLAGSHIP_BLOG_CTA_SLUGS = [
  "solana-tokenized-stocks-235m-holders-raydium-10b",
  "building-sofinance-same-stock-lp-and-ai-agent-on-solana",
  "anthropic-ant-record-close-xstocks-frxusd-same-stock-lp",
  "spacex-starship-double-catch-spcx-spcxx-pool",
  "micron-fq1-semi-rally-nvdax-solana-pools",
] as const;

export function isFlagshipBlogCtaSlug(slug: string): boolean {
  return (FLAGSHIP_BLOG_CTA_SLUGS as readonly string[]).includes(slug);
}

const finiteTvl = (pool: Pick<HomepagePool, "tvlUsd">): number =>
  typeof pool.tvlUsd === "number" && Number.isFinite(pool.tvlUsd) ? pool.tvlUsd : -1;

/**
 * Highest-TVL same-stock pool whose public page can show the USD range/fee preview.
 * Pools without Calculate (Robinhood Chain today) are skipped so a conversion CTA lands
 * on a page that applies `?amount=` and `?preset=` immediately.
 */
export function highestTvlSameStockPool(snapshot: HomepagePoolsSnapshot | null): HomepagePool | null {
  const pools = seoPublicPools(snapshot).filter((pool) => isSameStockPool(pool) && poolSupportsCalculator(pool));
  if (pools.length === 0) return null;
  return [...pools].sort((a, b) => finiteTvl(b) - finiteTvl(a) || a.key.localeCompare(b.key))[0] ?? null;
}

/**
 * Public `/pools/<slug>` path for the flagship same-stock pool. The slug always comes from
 * `assignPublicPoolSlugs`, so a CTA cannot drift onto a URL the pool pages would 404.
 */
export function flagshipSameStockPoolPath(snapshot: HomepagePoolsSnapshot | null = null): string {
  const pools = seoPublicPools(snapshot);
  const slugs = assignPublicPoolSlugs(pools);
  const top = highestTvlSameStockPool(snapshot);
  if (top) {
    const slug = slugs.get(top.key);
    if (slug) return publicPoolPath(slug);
  }
  const pinned = pools.find((pool) => pool.poolAddress === FLAGSHIP_SAME_STOCK_POOL_ADDRESS);
  if (pinned) {
    const slug = slugs.get(pinned.key);
    if (slug) return publicPoolPath(slug);
  }
  return publicPoolPath(fallbackFlagshipSlug());
}

/** `/pools/<flagship>?amount=100&preset=tight` for homepage and blog conversion CTAs. */
export function conversionPoolPreviewHref(snapshot: HomepagePoolsSnapshot | null = null): string {
  return appendPoolPreviewParams(flagshipSameStockPoolPath(snapshot), CONVERSION_PREVIEW);
}

/**
 * Slug for the pinned Raydium SPCX 1 bps pool among the other listed SPCX/SPCXx venues, so the
 * fallback matches the live assignment (`spcx-spcxx-raydium-1bps`) even without a snapshot.
 */
function fallbackFlagshipSlug(): string {
  const siblings: HomepagePool[] = [
    sibling("raydium-clmm", FLAGSHIP_SAME_STOCK_POOL_ADDRESS, 1),
    sibling("raydium-clmm", "3ofY6ksvi5m2wRfKmYebCm4EoCWbciWgimaiieeL36hW", 5),
    sibling("meteora-dlmm", "5pw5tNUaZJpUCnYjZ1V3gd7XkLbrb4zA9pir4LFph2mj", 1),
    sibling("byreal-clmm", "7u3Sxhz2dpBTk7P9fgsnTeHA1rv2Es5R5rewaW7iNJnN", 0.5),
    sibling("orca-whirlpool", "F4nKWCptpuhXPhCaFFyWsiqNsUvVd6xVaE4HKpxmUADm", 4),
  ];
  return assignPublicPoolSlugs(siblings).get(`solana:${FLAGSHIP_SAME_STOCK_POOL_ADDRESS}`) ?? "spcx-spcxx-raydium-1bps";
}

function sibling(protocol: HomepagePool["protocol"], poolAddress: string, feeTierBps: number): HomepagePool {
  return {
    key: `solana:${poolAddress}`,
    chain: "solana",
    protocol,
    poolAddress,
    pairLabel: "SPCXx/SPCX",
    symbolA: "SPCX",
    symbolB: "SPCXx",
    nameA: "SpaceX - Backpack Securities",
    nameB: "SpaceX xStock",
    mintA: "SPCXxcqXj6e5dJDVNovHN8744zkbhM2bYudU45BimGb",
    mintB: "Xs3oZwbHvqis4NYcf4YKWmEia2eC84wSiVrcYcTqpH8",
    feeTierBps,
    tvlUsd: 0,
    volume24hUsd: 0,
    poolFeeApr24hPct: null,
  };
}
