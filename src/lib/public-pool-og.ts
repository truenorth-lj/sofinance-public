/**
 * View-model for the pool-page Open Graph card. Built from the same public pool
 * record as `/api/pools`, so the PNG and JSON cannot disagree.
 */
import { OPEN_RANGE_UI_PRESETS } from "@sofinance/engine/open-range-presets";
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
  fallbackLabel: string | null;
  fallbackValue: string | null;
  tvl: string;
  performanceFee: string;
  disclaimer: string;
};

const RANGE_BASIS = /^7d range estimate, ([a-z]+) preset$/;

/** Human preset name for the share card, e.g. "Micro preset". */
export function publicPoolOgBasisLabel(basis: string): string {
  const match = RANGE_BASIS.exec(basis);
  if (!match) return basis;
  const preset = OPEN_RANGE_UI_PRESETS.find((item) => item.id === match[1]);
  return `${preset?.shortLabel ?? match[1]} preset`;
}

function performanceFeeLabel(fee: number): string {
  if (!Number.isFinite(fee) || fee === 0) return "No performance fee";
  const pct = fee * 100;
  const text = Number.isInteger(pct) ? String(pct) : pct.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
  return `Performance fee ${text}%`;
}

export function publicPoolOgCard(record: PublicPoolRecord): PublicPoolOgCard {
  const hasApr = typeof record.apr_7d === "number" && Number.isFinite(record.apr_7d) && record.apr_basis !== null;
  return {
    pair: record.pair,
    chainVenue: `${record.chain} · ${record.venue}`,
    aprLabel: hasApr ? "Est. 7d APR" : null,
    aprValue: hasApr ? formatAprPct(record.apr_7d) : null,
    aprBasis: hasApr && record.apr_basis ? publicPoolOgBasisLabel(record.apr_basis) : null,
    fallbackLabel: hasApr ? null : "24h volume",
    fallbackValue: hasApr ? null : formatPoolUsd(record.volume_24h_usd),
    tvl: formatPoolUsd(record.tvl_usd),
    performanceFee: performanceFeeLabel(record.performance_fee),
    disclaimer: record.disclaimer,
  };
}
