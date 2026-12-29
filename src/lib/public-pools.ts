/**
 * Public read-only pool feed shared by `/api/pools` and the pool-page OG cards.
 * Pure: no fetching. APR publication reuses `summarizeApr7d` so a capped or expired
 * range never leaves this module as a number.
 */
import { OPEN_RANGE_UI_PRESETS } from "@sofinance/engine/open-range-presets";
import { venueClaimFeeBps, venueSingleTokenDeposit, publicDexLabel } from "@/lib/dex/ui";
import type { HomepagePool } from "@/lib/homepage-pools";
import { poolPairLabel } from "@/lib/pool-names";
import { appendPoolPreviewParams, parsePreviewPresetParam, type PoolPreviewPreset } from "@/lib/pool-preview-params";
import { assignListedPublicPoolSlugs, listedPublicPools } from "@/lib/public-pool-slugs";
import { CANONICAL_SITE_URL, publicPoolPath } from "@/lib/public-urls";
import { highestRangeSummary } from "@/lib/range-apr/preset-list";
import { rangeAprPayload } from "@/lib/range-apr/display-policy";
import type { PoolRangeAprPayload } from "@/lib/range-apr/types";
import { CHAIN_LABELS } from "@/lib/unified-pools/model";
import { summarizeApr7d } from "@/lib/unified-pools/apr7d";

export const PUBLIC_POOLS_DISCLAIMER = "Fees not guaranteed";
export const PUBLIC_POOLS_DEEP_LINK_AMOUNT = "100";
/** Used when the published APR is whole-pool or null. Range-estimate APRs use their own preset. */
export const PUBLIC_POOLS_DEEP_LINK_PRESET = "tight" as const;
const RANGE_APR_BASIS = /^7d range estimate, ([a-z]+) preset$/;
export const PUBLIC_POOLS_FEE_TIER_NOTE =
  "fee_tier_bps is the pool's own trading fee tier in basis points, not SoFinance's swap fee.";

export type PublicAprBasis =
  | `7d range estimate, ${string} preset`
  | "whole-pool 7d APR";

export type PublicPoolRecord = {
  pool_slug: string;
  pair: string;
  chain: string;
  venue: string;
  /** Pool trading fee tier in bps. Distinct from SoFinance's swap fee. */
  fee_tier_bps: number | null;
  /** Same 7d figure the site displays, as a percentage. */
  apr_7d: number | null;
  apr_basis: PublicAprBasis | null;
  tvl_usd: number | null;
  volume_24h_usd: number | null;
  deep_link: string;
  single_token_deposit: boolean;
  /** Decimal fraction of claimed fees. 0 when the venue charges none. */
  performance_fee: number;
  disclaimer: typeof PUBLIC_POOLS_DISCLAIMER;
};

export type PublicPoolsFeed = {
  updated_at: string;
  fee_tier_note: typeof PUBLIC_POOLS_FEE_TIER_NOTE;
  pools: PublicPoolRecord[];
};

const NULL_APR = { apr_7d: null, apr_basis: null } as const;

/** Preset the deep link should open so it matches the published 7d APR. */
export function publicPoolDeepLinkPreset(aprBasis: PublicAprBasis | null | undefined): PoolPreviewPreset {
  const match = aprBasis ? RANGE_APR_BASIS.exec(aprBasis) : null;
  const parsed = match ? parsePreviewPresetParam(match[1]) : null;
  return parsed ?? PUBLIC_POOLS_DEEP_LINK_PRESET;
}

export function publicPoolDeepLink(
  slug: string,
  origin = CANONICAL_SITE_URL,
  aprBasis: PublicAprBasis | null = null,
): string {
  const path = appendPoolPreviewParams(publicPoolPath(slug), {
    amount: PUBLIC_POOLS_DEEP_LINK_AMOUNT,
    preset: publicPoolDeepLinkPreset(aprBasis),
  });
  return `${origin.replace(/\/$/, "")}${path}`;
}

/** Performance fee as a fraction of claimed fees. Derived from the venue claim rule (0 when claim is free). */
export function publicPerformanceFee(protocol: string): number {
  return venueClaimFeeBps(protocol) / 10_000;
}

export function publicSingleTokenDeposit(protocol: string): boolean {
  return venueSingleTokenDeposit(protocol);
}

/**
 * Publish the same 7d figure the site shows, with an explicit basis. Expired (>48h),
 * missing, 24h-only, or still-capped range numbers become null for both fields.
 */
export function publishPublicApr7d(
  payload: PoolRangeAprPayload | null | undefined,
  protocol: HomepagePool["protocol"],
  nowMs: number,
): { apr_7d: number | null; apr_basis: PublicAprBasis | null } {
  if (!payload) return NULL_APR;
  const state = summarizeApr7d(payload, protocol, nowMs);
  if (state.status !== "ready" || !Number.isFinite(state.aprPct)) return NULL_APR;
  if (state.poolWide) {
    if (state.poolWideWindow !== "7d") return NULL_APR;
    return { apr_7d: state.aprPct, apr_basis: "whole-pool 7d APR" };
  }
  const priced = rangeAprPayload(payload);
  const best = highestRangeSummary(OPEN_RANGE_UI_PRESETS, priced);
  if (!best) return NULL_APR;
  const preset = priced.presets.find((item) => item.id === best.id);
  if (preset?.estimate.status === "ok" && preset.estimate.capped === true) return NULL_APR;
  return { apr_7d: state.aprPct, apr_basis: `7d range estimate, ${best.id} preset` };
}

export function publicPoolRecord(
  pool: HomepagePool,
  slug: string,
  apr: { apr_7d: number | null; apr_basis: PublicAprBasis | null },
  origin = CANONICAL_SITE_URL,
): PublicPoolRecord {
  return {
    pool_slug: slug,
    pair: poolPairLabel(pool, " / "),
    chain: CHAIN_LABELS[pool.chain],
    venue: publicDexLabel(pool.protocol),
    fee_tier_bps: typeof pool.feeTierBps === "number" && Number.isFinite(pool.feeTierBps) ? pool.feeTierBps : null,
    apr_7d: apr.apr_7d,
    apr_basis: apr.apr_basis,
    tvl_usd: pool.tvlUsd,
    volume_24h_usd: pool.volume24hUsd,
    deep_link: publicPoolDeepLink(slug, origin, apr.apr_basis),
    single_token_deposit: publicSingleTokenDeposit(pool.protocol),
    performance_fee: publicPerformanceFee(pool.protocol),
    disclaimer: PUBLIC_POOLS_DISCLAIMER,
  };
}

export function buildPublicPoolsFeed(input: {
  pools: readonly HomepagePool[];
  aprByKey: Readonly<Record<string, { apr_7d: number | null; apr_basis: PublicAprBasis | null }>>;
  updatedAt: string;
  origin?: string;
}): PublicPoolsFeed {
  const slugs = assignListedPublicPoolSlugs(input.pools);
  const pools = listedPublicPools(input.pools)
    .flatMap((pool) => {
      const slug = slugs.get(pool.key);
      if (!slug) return [];
      const apr = input.aprByKey[pool.key] ?? NULL_APR;
      return [publicPoolRecord(pool, slug, apr, input.origin)];
    })
    .sort((a, b) => a.pool_slug.localeCompare(b.pool_slug));
  return { updated_at: input.updatedAt, fee_tier_note: PUBLIC_POOLS_FEE_TIER_NOTE, pools };
}

export function findPublicPoolRecord(feed: PublicPoolsFeed, slug: string): PublicPoolRecord | null {
  return feed.pools.find((pool) => pool.pool_slug === slug) ?? null;
}
