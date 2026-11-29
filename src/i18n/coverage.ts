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
    "/faq",
    "/docs",
    "/docs/fee-apr",
    "/docs/risks",
    "/docs/withdraw",
    "/docs/security",
  ],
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

/** Locales prerendered by the `[locale]` layout: English, plus a locale once any of its area is translated. */
export function prerenderedLocales(coverage: Coverage = COVERAGE): Locale[] {
  return LOCALES.filter((locale) => locale === DEFAULT_LOCALE || coverage[locale].length > 0);
}
