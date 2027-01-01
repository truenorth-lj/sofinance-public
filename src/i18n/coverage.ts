import { DEFAULT_LOCALE, LOCALES, type Locale, type PrefixedLocale } from "./config";

/**
 * Which locale-free public paths are translated, per prefixed locale. A rule is an exact path (`/learn`) or a subtree
 * (`/learn/*`: everything below `/learn`, not `/learn` itself).
 *
 * This list is the single gate for a translated page going live: the proxy answers every other `/zh-hans/*` path with a
 * real 404, the language switcher hides itself, and pages, hreflang and the sitemap emit nothing for the locale. A
 * translation PR adds its area here in the same commit as its copy; coverage.test checks every entry against the zh
 * content (no listed page without a translation, no translation left unlisted).
 */
export type Coverage = Readonly<Record<PrefixedLocale, readonly string[]>>;

export const COVERAGE: Coverage = {
  "zh-hans": [
    // Homepage: listed so the #566 switcher appears on `/` and `/zh-hans`. The zh page omits the fee trust line (LJ: 手续费不用额外写) and does not wait on #549.
    "/",
    // B1: the /learn index, three core guides and one blog post.
    "/learn",
    "/learn/what-is-a-same-stock-lp-pool",
    "/learn/how-to-open-an-lp-position",
    "/learn/impermanent-loss-on-same-stock-pools",
    "/blog/lp-position-out-of-range",
    // B2: the blog index and every other blog post (dex-evolution after LJ signed off its fee copy), the FAQ, and the docs except /docs/fees (that waits for #549).
    "/blog",
    "/blog/compound-lp-trading-fees-raydium-meteora",
    "/blog/competitor-comparison",
    "/blog/dex-evolution",
    "/blog/how-to-provide-liquidity-raydium-orca-meteora",
    "/blog/robinhood-chain-stock-lp-uniswap-v4",
    "/blog/same-stock-pool-vs-stock-usdc-pool",
    "/blog/xstocks-multiplier-explained",
    "/blog/xstocks-xpoints",
    "/blog/tokenized-stocks-record-27-83b-november-2026",
    "/blog/anthropic-ant-record-close-xstocks-frxusd-same-stock-lp",
    "/blog/solana-tokenized-stocks-235m-holders-raydium-10b",
    "/faq",
    // CoinGecko RWA MCP intro.
    "/mcp",
    "/docs",
    "/docs/fee-apr",
    "/docs/risks",
    "/docs/withdraw",
    "/docs/security",
    // B3: the two use cases, the pools list and the pool pages (the pool pages are noindex: see NOINDEX).
    "/use-cases/tsla-same-stock-lp",
    "/use-cases/spcx-same-stock-lp",
    "/pools",
    "/pools/*",
  ],
};

/**
 * Covered paths that are served but not indexed in that locale: `noindex,follow`, a self canonical, no hreflang pair
 * (metadata `alternates.languages`, sitemap `xhtml:link`, and `hrefLang` on the language switch) and no sitemap
 * entry (PM: zh pool pages in v1, design §9.5; revisit once each has enough Chinese prose). The English page stays
 * as it was: no alternates, since its zh twin is not indexed. The switch still links there so a reader can open it.
 */
export const NOINDEX: Coverage = {
  "zh-hans": ["/pools/*"],
};

function matches(rule: string, path: string) {
  return rule.endsWith("/*") ? path.startsWith(rule.slice(0, -1)) : rule === path;
}

/** English covers everything; another locale covers only the paths its rules list. */
export function isCovered(locale: Locale, path: string, coverage: Coverage = COVERAGE): boolean {
  if (locale === DEFAULT_LOCALE) return true;
  return coverage[locale].some((rule) => matches(rule, path));
}

/** Locales in which `path` exists, English first. */
export function localesFor(path: string, coverage: Coverage = COVERAGE): Locale[] {
  return LOCALES.filter((locale) => isCovered(locale, path, coverage));
}

/** `path` in `locale` may be indexed: English always; another locale unless NOINDEX lists the path. */
export function isIndexed(locale: Locale, path: string, noindex: Coverage = NOINDEX): boolean {
  if (locale === DEFAULT_LOCALE) return true;
  return !noindex[locale].some((rule) => matches(rule, path));
}

/** Locales in which `path` exists and may be indexed: the hreflang set, the sitemap URLs and the OG alternates. */
export function indexedLocalesFor(path: string, coverage: Coverage = COVERAGE, noindex: Coverage = NOINDEX): Locale[] {
  return localesFor(path, coverage).filter((locale) => isIndexed(locale, path, noindex));
}

/** Locales prerendered by the `[locale]` layout: English, plus a locale once any of its area is translated. */
export function prerenderedLocales(coverage: Coverage = COVERAGE): Locale[] {
  return LOCALES.filter((locale) => locale === DEFAULT_LOCALE || coverage[locale].length > 0);
}
