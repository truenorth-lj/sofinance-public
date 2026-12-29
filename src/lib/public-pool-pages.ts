import { HIGHEST_RANGE_APR_7D_HELP } from "@/lib/apr-labels/copy";
import { formatAprPct } from "@/lib/apr-labels/format-apr";
import { publicDexLabel } from "@/lib/dex/ui";
import { formatPoolUsd } from "@/lib/format/usd";
import { aprLookupFrom, type HomepagePool, type HomepagePoolsSnapshot } from "@/lib/homepage-pools";
import { isBtcPool, isCuratedCryptoPool } from "@/lib/pool-metrics/same-stock-pair";
import {
  assignListedPublicPoolSlugs,
  isPublicBaseListedPool,
  listedPublicPools,
} from "@/lib/public-pool-slugs";
import type { JsonLd } from "@/lib/json-ld";
import { poolFeeTierLabel, poolPairLabel, unifiedPoolFeeLabel } from "@/lib/pool-names";
import {
  APP_ROUTES,
  CANONICAL_SITE_URL,
  buildOpenPositionPath,
  publicPoolPath,
} from "@/lib/public-urls";
import { CURATED_TOKEN_NAMES } from "@/lib/curated-token-names";
import { pageMetadata } from "@/lib/seo";
import { scaledUiFairNote, scaledUiFairNoteParts } from "@/lib/fair-price";
import { CHAIN_LABELS } from "@/lib/unified-pools/model";
import { DEFAULT_LOCALE, LOCALE_HTML_LANG, type Locale } from "@/i18n/config";
import { isIndexed } from "@/i18n/coverage";
import { localizedHref } from "@/i18n/links";
import { localizedPath } from "@/i18n/routing";
import { poolsCopy } from "@/lib/pools-copy";

const dash = "—";

export {
  assignListedPublicPoolSlugs,
  assignPublicPoolSlugs,
  isListedPublicPool,
  isPublicBaseListedPool,
  listedPublicPools,
  publicDexSlug,
  publicPoolPairBase,
  seoPublicPools,
} from "@/lib/public-pool-slugs";

/** The only time the phrase "7d APR" may appear on a per-pool page (the facts label). */
export const PUBLIC_POOL_APR_LABEL = "7d APR";

export type PublicPoolPageModel = {
  slug: string;
  path: string;
  pool: HomepagePool;
  pairLabel: string;
  /** Both tokens by symbol and issuer name, for BTC pools where two mints share the symbol WBTC; null otherwise. */
  tokens: string | null;
  title: string;
  metaTitle: string;
  metaDescription: string;
  chain: string;
  dex: string;
  feeTier: string;
  tvl: string;
  volume24h: string;
  apr7d: string;
  aprHelp: string;
  scaledUiFair: string | null;
  openInAppHref: string;
  listHref: string;
};

/** "cbBTC: Coinbase Wrapped BTC · WBTC: Wrapped BTC (BitGo native)": names come from the mint address, never the symbol. */
function tokenIdentityLabel(pool: HomepagePool): string | null {
  if (!pool.mintA || !pool.mintB || !isBtcPool(pool)) return null;
  const part = (symbol: string, mint: string) => `${symbol}: ${CURATED_TOKEN_NAMES[mint] ?? symbol}`;
  return `${part(pool.symbolA, pool.mintA)} · ${part(pool.symbolB, pool.mintB)}`;
}

export function publicPoolPageModel(pool: HomepagePool, apr7dPct: number | null, slug: string): PublicPoolPageModel {
  const pairLabel = poolPairLabel(pool, " / ");
  const dex = publicDexLabel(pool.protocol);
  const chain = CHAIN_LABELS[pool.chain];
  const title = `${pairLabel} pool on ${dex}`;
  // The meta title keeps the plain tier; the page shows an adaptive pool's tier as its base fee.
  const feeTier = poolFeeTierLabel(pool.feeTierBps);
  const feeTierShown = unifiedPoolFeeLabel(pool) ?? poolFeeTierLabel(pool.feeTierBps, pool.adaptiveFee === true);
  const path = publicPoolPath(slug);
  return {
    slug,
    path,
    pool,
    pairLabel,
    tokens: tokenIdentityLabel(pool),
    title,
    metaTitle: feeTier ? `${title}, ${feeTier} (${chain})` : `${title} (${chain})`,
    metaDescription: isCuratedCryptoPool(pool) || isPublicBaseListedPool(pool)
      ? `${pairLabel} liquidity pool on ${dex} (${chain}): TVL, 24h volume and an estimated 7-day fee APR. Not a prediction. Fee income can vary.`
      : `${pairLabel} same-stock pool on ${dex} (${chain}): TVL, 24h volume and an estimated 7-day fee APR. Not a prediction. Fees not guaranteed.`,
    chain,
    dex,
    feeTier: feeTierShown ?? dash,
    tvl: formatPoolUsd(pool.tvlUsd),
    volume24h: formatPoolUsd(pool.volume24hUsd),
    apr7d: formatAprPct(apr7dPct),
    aprHelp: HIGHEST_RANGE_APR_7D_HELP,
    scaledUiFair: scaledUiFairNote(pool),
    openInAppHref: buildOpenPositionPath(pool.poolAddress),
    listHref: APP_ROUTES.rwaPairs,
  };
}

export function listPublicPoolPageModels(snapshot: HomepagePoolsSnapshot | null): PublicPoolPageModel[] {
  const pools = snapshot ? listedPublicPools(snapshot.pools) : [];
  if (!snapshot || pools.length === 0) return [];
  const slugs = assignListedPublicPoolSlugs(pools);
  const lookup = aprLookupFrom(snapshot.apr7d);
  return [...pools]
    .sort((a, b) => a.key.localeCompare(b.key))
    .flatMap((pool) => {
      const slug = slugs.get(pool.key);
      return slug ? [publicPoolPageModel(pool, lookup(pool), slug)] : [];
    });
}

export function findPublicPoolPageModel(snapshot: HomepagePoolsSnapshot | null, slug: string): PublicPoolPageModel | null {
  if (!snapshot || !slug) return null;
  return listPublicPoolPageModels(snapshot).find((page) => page.slug === slug) ?? null;
}

/** Server-built `pool.key → /pools/<slug>` map for card and list-row name links. Pools without a slug are omitted. */
export function publicPoolDetailHrefs(snapshot: HomepagePoolsSnapshot | null, locale: Locale = DEFAULT_LOCALE): Readonly<Record<string, string>> {
  const pools = listedPublicPools(snapshot?.pools ?? []);
  if (pools.length === 0) return {};
  const slugs = assignListedPublicPoolSlugs(pools);
  const hrefs: Record<string, string> = {};
  for (const [key, slug] of slugs) hrefs[key] = localizedHref(publicPoolPath(slug), locale);
  return hrefs;
}

/**
 * The pool page in `locale`: English as built; zh with its title, meta and APR help in Chinese (pair, DEX, chain and
 * numbers unchanged). `path` and `listHref` stay locale-free; the page and JSON-LD prefix them.
 */
export function localizedPoolPageModel(model: PublicPoolPageModel, locale: Locale): PublicPoolPageModel {
  if (locale === DEFAULT_LOCALE) return model;
  const copy = poolsCopy(locale);
  const title = copy.detail.title(model.pairLabel, model.dex);
  const feeTier = poolFeeTierLabel(model.pool.feeTierBps);
  return {
    ...model,
    title,
    ...(feeTier && model.pool.adaptiveFee ? { feeTier: unifiedPoolFeeLabel(model.pool, copy) ?? copy.card.adaptiveFeeTier(feeTier) } : {}),
    metaTitle: copy.detail.metaTitle(title, model.chain, feeTier),
    metaDescription: copy.detail.metaDescription(model.pairLabel, model.dex, model.chain, isCuratedCryptoPool(model.pool) || isPublicBaseListedPool(model.pool)),
    aprHelp: copy.apr.aprHelp,
    scaledUiFair: (() => { const parts = scaledUiFairNoteParts(model.pool); return parts ? copy.notes.fair(parts) : null; })(),
  };
}

export function publicPoolJsonLd(model: PublicPoolPageModel, locale: Locale = DEFAULT_LOCALE): JsonLd {
  const url = `${CANONICAL_SITE_URL}${localizedPath(model.path, locale)}`;
  const listUrl = `${CANONICAL_SITE_URL}${localizedPath(model.listHref, locale)}`;
  const copy = poolsCopy(locale);
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebPage",
        "@id": `${url}#page`,
        name: model.metaTitle,
        description: model.metaDescription,
        url,
        isPartOf: { "@id": `${CANONICAL_SITE_URL}/#website` },
        inLanguage: LOCALE_HTML_LANG[locale],
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: copy.detail.home, item: CANONICAL_SITE_URL },
          { "@type": "ListItem", position: 2, name: copy.listName, item: listUrl },
          { "@type": "ListItem", position: 3, name: model.title, item: url },
        ],
      },
    ],
  };
}

/** English: indexable as before. zh: `noindex,follow` with a self canonical and no hreflang (coverage NOINDEX). */
export function publicPoolOgImagePath(slug: string, locale: Locale = DEFAULT_LOCALE): string {
  return localizedPath(`${publicPoolPath(slug)}/opengraph-image`, locale);
}

export function publicPoolMetadata(model: PublicPoolPageModel, locale: Locale = DEFAULT_LOCALE) {
  const metadata = pageMetadata({
    title: model.metaTitle,
    description: model.metaDescription,
    path: model.path,
    locale,
  });
  const image = {
    url: publicPoolOgImagePath(model.slug, locale),
    width: 1200,
    height: 630,
    alt: `${model.pairLabel} 7d APR · ${model.chain}`,
  };
  const openGraph = metadata.openGraph && typeof metadata.openGraph === "object" ? metadata.openGraph : {};
  const twitter = metadata.twitter && typeof metadata.twitter === "object" ? metadata.twitter : {};
  const withImage = {
    ...metadata,
    openGraph: { ...openGraph, images: [image] },
    twitter: { ...twitter, images: [image.url] },
  };
  return isIndexed(locale, model.path) ? withImage : { ...withImage, robots: { index: false as const, follow: true as const } };
}

export function poolSitemapEntries(
  snapshot: HomepagePoolsSnapshot | null,
  lastModified: string,
): { path: string; lastModified: string; changeFrequency: "daily" }[] {
  return listPublicPoolPageModels(snapshot).map((page) => ({
    path: page.path,
    lastModified,
    changeFrequency: "daily" as const,
  }));
}
