import { DEFAULT_LOCALE, LOCALES, type Locale, type PrefixedLocale } from "./config";

/**
 * Which locale-free public paths are translated, per prefixed locale. A rule is an exact path (`/learn`) or a subtree
 * (`/learn/*`: everything below `/learn`, not `/learn` itself).
 *
 * This list is the single gate for a translated page going live: the proxy answers every other `/zh-hans/*` path with a
 * real 404, the language switcher hides itself, and pages, hreflang and the sitemap emit nothing for the locale. A
 * translation PR adds its area here in the same commit as its copy. Empty until B1.
 */
export type Coverage = Readonly<Record<PrefixedLocale, readonly string[]>>;

export const COVERAGE: Coverage = { "zh-hans": [] };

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
