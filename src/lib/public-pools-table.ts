import { HIGHEST_RANGE_APR_7D_HELP } from "@/lib/apr-labels/copy";
import { formatAprPct } from "@/lib/apr-labels/format-apr";
import { formatPoolUsd } from "@/lib/format/usd";
import type { HomepagePoolsSnapshot } from "@/lib/homepage-pools";
import { aprLookupFrom, rwaPairsDefaultOrder } from "@/lib/homepage-pools";
import type { JsonLd } from "@/lib/json-ld";
import { poolFeeTierLabel, poolPairLabel } from "@/lib/pool-names";
import { APP_ROUTES, CANONICAL_SITE_URL, publicPoolPath } from "@/lib/public-urls";
import { publicDexLabel } from "@/lib/dex/ui";
import { assignPublicPoolSlugs, seoPublicPools } from "@/lib/public-pool-pages";
import { CHAIN_LABELS, type UnifiedPool } from "@/lib/unified-pools/model";
import { DEFAULT_LOCALE, LOCALE_HTML_LANG, type Locale } from "@/i18n/config";
import { localizedHref } from "@/i18n/links";
import { localizedPath } from "@/i18n/routing";
import { poolsCopy } from "@/lib/pools-copy";

/** Breadcrumb, JSON-LD list name, and related /pools chrome. Neutral because the list includes LST pools such as SOL/hSOL. */
export const PUBLIC_POOLS_H1 = "Liquidity pools";

/**
 * On-page heading for the /pools crawler table (and the visible subline under the "Pools" h1).
 * Does not say "same-stock" because the interactive list also includes USDC/USDT.
 */
export const PUBLIC_POOLS_SSR_HEADING = "Liquidity pools on Solana, Robinhood Chain and Base";

/** One intro: names the DEXes, states the 7-day window, and includes "Fees not guaranteed." */
export const PUBLIC_POOLS_INTRO =
  `Raydium CLMM and Meteora DLMM on Solana, Uniswap v4 on Robinhood Chain, and Aerodrome, Uniswap v3 and Uniswap v4 on Base. ${HIGHEST_RANGE_APR_7D_HELP}`;

/** The only time the phrase "7d APR" may appear on this page (column header). */
export const PUBLIC_POOLS_APR_COLUMN = "7d APR";

type PublicPoolRow = {
  key: string;
  pairLabel: string;
  chain: string;
  dex: string;
  feeTier: string;
  tvl: string;
  volume24h: string;
  apr7d: string;
  href: string;
};

const dash = "—";

export function toPublicPoolRow(pool: UnifiedPool, apr7dPct: number | null, href: string, aprDelayed = false, locale: Locale = DEFAULT_LOCALE): PublicPoolRow {
  const apr7d = formatAprPct(apr7dPct);
  return {
    key: pool.key,
    pairLabel: poolPairLabel(pool, " / "),
    chain: CHAIN_LABELS[pool.chain],
    dex: publicDexLabel(pool.protocol),
    feeTier: poolFeeTierLabel(pool.feeTierBps, pool.adaptiveFee === true) ?? dash,
    tvl: formatPoolUsd(pool.tvlUsd),
    volume24h: formatPoolUsd(pool.volume24hUsd),
    apr7d: aprDelayed && apr7d !== dash ? `${apr7d} · ${poolsCopy(locale).apr.delayed}` : apr7d,
    href,
  };
}

/** Default /pools order (hide duplicates, 7-day estimate high to low). Row links go to /pools/{slug}. */
/** Rows in the default list order; `locale` prefixes each pool page link (`/zh-hans/pools/<slug>`). */
export function publicPoolRows(snapshot: HomepagePoolsSnapshot | null, locale: Locale = DEFAULT_LOCALE): PublicPoolRow[] {
  if (!snapshot) return [];
  const pools = seoPublicPools(snapshot);
  if (pools.length === 0) return [];
  const lookup = aprLookupFrom(snapshot.apr7d);
  const delayed = snapshot.apr7dDelayed ?? {};
  const slugs = assignPublicPoolSlugs(pools);
  return rwaPairsDefaultOrder(pools, lookup).map((pool) => {
    const slug = slugs.get(pool.key);
    if (!slug) throw new Error(`missing public slug for ${pool.key}`);
    return toPublicPoolRow(pool, lookup(pool), localizedHref(publicPoolPath(slug), locale), delayed[pool.key] === true, locale);
  });
}

export function publicPoolsItemListJsonLd(snapshot: HomepagePoolsSnapshot | null, locale: Locale = DEFAULT_LOCALE): JsonLd | null {
  const rows = publicPoolRows(snapshot, locale);
  if (rows.length === 0) return null;
  const copy = poolsCopy(locale);
  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: locale === DEFAULT_LOCALE ? PUBLIC_POOLS_H1 : copy.listName,
    description: locale === DEFAULT_LOCALE ? PUBLIC_POOLS_INTRO : copy.intro,
    url: `${CANONICAL_SITE_URL}${localizedPath(APP_ROUTES.rwaPairs, locale)}`,
    ...(locale === DEFAULT_LOCALE ? {} : { inLanguage: LOCALE_HTML_LANG[locale] }),
    numberOfItems: rows.length,
    itemListElement: rows.map((row, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: `${row.pairLabel} · ${row.dex} · ${row.chain}`,
      url: `${CANONICAL_SITE_URL}${row.href}`,
    })),
  };
}
