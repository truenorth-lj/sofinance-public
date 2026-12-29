/**
 * View-model for the pool-page Open Graph card. Built from the same public pool
 * record as `/api/pools`, so the PNG and JSON cannot disagree.
 */
import { formatAprPct } from "@/lib/apr-labels/format-apr";
import { formatPoolUsd } from "@/lib/format/usd";
import type { PublicPoolRecord } from "@/lib/public-pools";

export const PUBLIC_POOL_OG_SIZE = { width: 1200, height: 630 } as const;

export type PublicPoolOgCard = {
  pair: string;
  chainVenue: string;
  aprLabel: string | null;
  aprValue: string | null;
  aprBasis: string | null;
  tvl: string;
  performanceFee: string;
  disclaimer: string;
};

export function publicPoolOgCard(record: PublicPoolRecord): PublicPoolOgCard {
  const hasApr = typeof record.apr_7d === "number" && Number.isFinite(record.apr_7d) && record.apr_basis !== null;
  return {
    pair: record.pair,
    chainVenue: `${record.chain} · ${record.venue}`,
    aprLabel: hasApr ? "Est. 7d APR" : null,
    aprValue: hasApr ? formatAprPct(record.apr_7d) : null,
    aprBasis: hasApr ? record.apr_basis : null,
    tvl: formatPoolUsd(record.tvl_usd),
    performanceFee: record.performance_fee === 0 ? "no performance fee" : `performance fee ${record.performance_fee}`,
    disclaimer: record.disclaimer,
  };
}
