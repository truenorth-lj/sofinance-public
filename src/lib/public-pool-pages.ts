import { HIGHEST_RANGE_APR_7D_HELP } from "@/lib/apr-labels/copy";
import { formatAprPct } from "@/lib/apr-labels/format-apr";
import { DEX_IDS, normalizeDexId } from "@/lib/dex/types";
import { publicDexLabel } from "@/lib/dex/ui";
import { formatPoolUsd } from "@/lib/format/usd";
import { aprLookupFrom, type HomepagePool, type HomepagePoolsSnapshot } from "@/lib/homepage-pools";
import { isBtcPool, isCuratedCryptoPool, isPublicSeoPool } from "@/lib/pool-metrics/same-stock-pair";
import type { JsonLd } from "@/lib/json-ld";
import { poolFeeTierLabel, poolPairLabel } from "@/lib/pool-names";
import {
  APP_ROUTES,
  CANONICAL_SITE_URL,
  buildOpenPositionPath,
  publicPoolPath,
} from "@/lib/public-urls";
import { CURATED_TOKEN_NAMES } from "@/lib/curated-token-names";
import { pageMetadata } from "@/lib/seo";
import { scaledUiFairNote, scaledUiFairNoteParts } from "@/lib/fair-price";
import { CHAIN_LABELS, type UnifiedPool } from "@/lib/unified-pools/model";
import { DEFAULT_LOCALE, LOCALE_HTML_LANG, type Locale } from "@/i18n/config";
import { isIndexed } from "@/i18n/coverage";
import { localizedHref } from "@/i18n/links";
import { localizedPath } from "@/i18n/routing";
import { poolsCopy } from "@/lib/pools-copy";

const SLUG_TOKEN = /[^a-z0-9]+/g;
const dash = "—";

/** Alphabetical symbol order would be hsol-sol; the public URL is /pools/sol-hsol. */
const PUBLIC_PAIR_BASE_OVERRIDES: Readonly<Record<string, string>> = {
  "hsol-sol": "sol-hsol", "hsol-wsol": "sol-hsol",
  "jupsol-sol": "sol-jupsol", "jupsol-wsol": "sol-jupsol",
};

/**
 * Slugs that are already public (or reserved) for a specific pool address. A pinned pool always takes its slug, in every
 * snapshot and however many pools of its pair, DEX or group are present, and its slug is reserved: when a pinned pool is
 * missing from a snapshot (a failed refresh), no sibling pool takes over its indexed URL.
 */
const PINNED_PUBLIC_SLUGS: Readonly<Record<string, string>> = {
  // Orca cbBTC/WBTC 1 bps (Wormhole WBTC) keeps the URL it had before the 5 bps pool arrived.
  "4v8ufj8Hj7UvFgtofQJAtzUud5xomwZfEqfCTHZ4wM72": "cbbtc-wbtc-orca",
  // Orca cbBTC/WBTC 5 bps (BitGo native WBTC).
  "32fJx2PJNBVHqTPwufmeTUystaEPmUQ2WhQXFoouiWHb": "cbbtc-wbtc-orca-5bps",
};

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
  /** Ready APR is past the 26h freshness window; the page labels it delayed until the 48h cutoff. */
  aprDelayed: boolean;
  aprHelp: string;
  scaledUiFair: string | null;
  openInAppHref: string;
  listHref: string;
};

function symbolSlugToken(symbol: string): string {
  return symbol.toLowerCase().replace(SLUG_TOKEN, "") || "token";
}

/** Stable pair token, symbols sorted so A/B and B/A share one base (tsla-tslax, nvda-nvdaon). */
export function publicPoolPairBase(pool: Pick<UnifiedPool, "symbolA" | "symbolB">): string {
  const tokens = [symbolSlugToken(pool.symbolA), symbolSlugToken(pool.symbolB)].sort();
  const base = `${tokens[0]}-${tokens[1]}`;
  return PUBLIC_PAIR_BASE_OVERRIDES[base] ?? base;
}

/** Brand token of the canonical DEX id (raydium-clmm → raydium). Unknown ids still use the first kebab segment. */
export function publicDexSlug(protocol: string): string {
  const canonical = normalizeDexId(protocol);
  const id = canonical ?? protocol.toLowerCase().replace(SLUG_TOKEN, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
  return id.split("-")[0] || "dex";
}

function protocolPriority(protocol: string): number {
  const canonical = normalizeDexId(protocol);
  return canonical ? DEX_IDS.indexOf(canonical) : DEX_IDS.length + 1;
}

function addressSlugPart(address: string): string {
  const raw = address.replace(/^0x/i, "").toLowerCase().replace(SLUG_TOKEN, "");
  return raw.slice(-6) || "pool";
}

/** Integer tiers stay `25bps`. A fraction keeps hundredths (`0.5` → `0p5bps`) so it cannot share `1bps`. */
function feeSlugPart(pool: Pick<UnifiedPool, "feeTierBps" | "poolAddress">): string {
  const bps = pool.feeTierBps;
  if (typeof bps === "number" && Number.isFinite(bps) && bps >= 0) {
    const shown = Math.round(bps * 100) / 100;
    const text = Number.isInteger(shown) ? String(shown) : shown.toFixed(2).replace(/0+$/, "").replace(".", "p");
    return `${text}bps`;
  }
  return addressSlugPart(pool.poolAddress);
}

/**
 * Stable public slugs for every pool in a snapshot. The unsuffixed pair slug (e.g. tsla-tslax) is given only to the
 * unique pool of the highest-priority registered DEX for that pair; other DEXes get a registry-derived suffix
 * (tsla-tslax-meteora). Same-DEX fee-tier collisions use a fee suffix. Ranking never changes a slug.
 */
export function assignPublicPoolSlugs(pools: readonly UnifiedPool[]): Map<string, string> {
  const byBase = new Map<string, UnifiedPool[]>();
  for (const pool of pools) {
    const base = publicPoolPairBase(pool);
    const list = byBase.get(base);
    if (list) list.push(pool);
    else byBase.set(base, [pool]);
  }

  const slugs = new Map<string, string>();
  // Every pinned slug is reserved for its pool, present in this snapshot or not.
  const used = new Set<string>(Object.values(PINNED_PUBLIC_SLUGS));
  const take = (pool: UnifiedPool, candidate: string) => {
    let slug = candidate;
    if (used.has(slug)) slug = `${candidate}-${addressSlugPart(pool.poolAddress)}`;
    let n = 2;
    while (used.has(slug)) {
      slug = `${candidate}-${addressSlugPart(pool.poolAddress)}-${n}`;
      n += 1;
    }
    used.add(slug);
    slugs.set(pool.key, slug);
  };

  // Pinned pools take their slug first; the reservation above keeps every other pool's candidate (plain, DEX or fee
  // suffixed) off it.
  for (const pool of pools) {
    const pinned = PINNED_PUBLIC_SLUGS[pool.poolAddress];
    if (pinned) slugs.set(pool.key, pinned);
  }

  for (const [base, allGroup] of [...byBase.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const group = allGroup.filter((pool) => !slugs.has(pool.key));
    if (group.length === 0) continue;
    if (group.length === 1) {
      take(group[0]!, base);
      continue;
    }
    const byProtocol = new Map<string, UnifiedPool[]>();
    for (const pool of group) {
      const id = normalizeDexId(pool.protocol) ?? pool.protocol;
      const list = byProtocol.get(id);
      if (list) list.push(pool);
      else byProtocol.set(id, [pool]);
    }
    const protocols = [...byProtocol.keys()].sort((a, b) => protocolPriority(a) - protocolPriority(b) || a.localeCompare(b));
    const preferred = protocols[0]!;
    const unsuffixedProtocol = (byProtocol.get(preferred)?.length ?? 0) === 1 ? preferred : null;
    for (const id of protocols) {
      const members = byProtocol.get(id)!;
      const dex = publicDexSlug(id);
      if (members.length === 1) {
        const pool = members[0]!;
        take(pool, id === unsuffixedProtocol ? base : `${base}-${dex}`);
        continue;
      }
      for (const pool of [...members].sort((a, b) => a.key.localeCompare(b.key))) {
        take(pool, `${base}-${dex}-${feeSlugPart(pool)}`);
      }
    }
  }
  return slugs;
}

/** Pools that may appear on /pools/{slug}, the SSR table, the sitemap and public JSON-LD. */
export function seoPublicPools(snapshot: HomepagePoolsSnapshot | null): HomepagePool[] {
  return snapshot ? snapshot.pools.filter(isPublicSeoPool) : [];
}

/** "cbBTC: Coinbase Wrapped BTC · WBTC: Wrapped BTC (BitGo native)": names come from the mint address, never the symbol. */
function tokenIdentityLabel(pool: HomepagePool): string | null {
  if (!pool.mintA || !pool.mintB || !isBtcPool(pool)) return null;
  const part = (symbol: string, mint: string) => `${symbol}: ${CURATED_TOKEN_NAMES[mint] ?? symbol}`;
  return `${part(pool.symbolA, pool.mintA)} · ${part(pool.symbolB, pool.mintB)}`;
}

export function publicPoolPageModel(pool: HomepagePool, apr7dPct: number | null, slug: string, aprDelayed = false): PublicPoolPageModel {
  const pairLabel = poolPairLabel(pool, " / ");
  const dex = publicDexLabel(pool.protocol);
  const chain = CHAIN_LABELS[pool.chain];
  const title = `${pairLabel} pool on ${dex}`;
  // The meta title keeps the plain tier; the page shows an adaptive pool's tier as its base fee.
  const feeTier = poolFeeTierLabel(pool.feeTierBps);
  const feeTierShown = poolFeeTierLabel(pool.feeTierBps, pool.adaptiveFee === true);
  const path = publicPoolPath(slug);
  return {
    slug,
    path,
    pool,
    pairLabel,
    tokens: tokenIdentityLabel(pool),
    title,
    metaTitle: feeTier ? `${title}, ${feeTier} (${chain})` : `${title} (${chain})`,
    metaDescription: isCuratedCryptoPool(pool)
      ? `${pairLabel} liquidity pool on ${dex} (${chain}): TVL, 24h volume and an estimated 7-day fee APR. Not a prediction. Fee income can vary.`
      : `${pairLabel} same-stock pool on ${dex} (${chain}): TVL, 24h volume and an estimated 7-day fee APR. Not a prediction. Fees not guaranteed.`,
    chain,
    dex,
    feeTier: feeTierShown ?? dash,
    tvl: formatPoolUsd(pool.tvlUsd),
    volume24h: formatPoolUsd(pool.volume24hUsd),
    apr7d: formatAprPct(apr7dPct),
    aprDelayed: aprDelayed && apr7dPct !== null,
    aprHelp: HIGHEST_RANGE_APR_7D_HELP,
    scaledUiFair: scaledUiFairNote(pool),
    openInAppHref: buildOpenPositionPath(pool.poolAddress),
    listHref: APP_ROUTES.rwaPairs,
  };
}

export function listPublicPoolPageModels(snapshot: HomepagePoolsSnapshot | null): PublicPoolPageModel[] {
  const pools = seoPublicPools(snapshot);
  if (!snapshot || pools.length === 0) return [];
  const slugs = assignPublicPoolSlugs(pools);
  const lookup = aprLookupFrom(snapshot.apr7d);
  const delayed = snapshot.apr7dDelayed ?? {};
  return [...pools]
    .sort((a, b) => a.key.localeCompare(b.key))
    .flatMap((pool) => {
      const slug = slugs.get(pool.key);
      return slug ? [publicPoolPageModel(pool, lookup(pool), slug, delayed[pool.key] === true)] : [];
    });
}

export function findPublicPoolPageModel(snapshot: HomepagePoolsSnapshot | null, slug: string): PublicPoolPageModel | null {
  if (!snapshot || !slug) return null;
  return listPublicPoolPageModels(snapshot).find((page) => page.slug === slug) ?? null;
}

/** Server-built `pool.key → /pools/<slug>` map for card and list-row name links. Pools without a slug are omitted. */
export function publicPoolDetailHrefs(snapshot: HomepagePoolsSnapshot | null, locale: Locale = DEFAULT_LOCALE): Readonly<Record<string, string>> {
  const pools = seoPublicPools(snapshot);
  if (pools.length === 0) return {};
  const slugs = assignPublicPoolSlugs(pools);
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
    ...(feeTier && model.pool.adaptiveFee ? { feeTier: copy.card.adaptiveFeeTier(feeTier) } : {}),
    metaTitle: copy.detail.metaTitle(title, model.chain, feeTier),
    metaDescription: copy.detail.metaDescription(model.pairLabel, model.dex, model.chain, isCuratedCryptoPool(model.pool)),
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
export function publicPoolMetadata(model: PublicPoolPageModel, locale: Locale = DEFAULT_LOCALE) {
  const metadata = pageMetadata({
    title: model.metaTitle,
    description: model.metaDescription,
    path: model.path,
    locale,
  });
  return isIndexed(locale, model.path) ? metadata : { ...metadata, robots: { index: false, follow: true } };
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
