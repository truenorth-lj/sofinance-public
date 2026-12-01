/**
 * Locales the site is routed for. Every page lives under `src/app/[locale]/`; English is served unprefixed (the
 * proxy rewrites `/x` → `/en/x`), other locales under `/<segment>/…`. `/en/*` is never public.
 * See sofi-specs/zh-hans-full-site-design.md.
 *
 * A locale being listed here does not publish anything: a prefixed path is a real 404 until its area is listed in
 * `coverage.ts` (the proxy checks it), so there is never an English page under `/zh-hans`.
 */
export const DEFAULT_LOCALE = "en" as const;

export const LOCALES = [DEFAULT_LOCALE, "zh-hans"] as const;

export type Locale = (typeof LOCALES)[number];

/** Locales served under a URL prefix (every locale but English). */
export type PrefixedLocale = Exclude<Locale, typeof DEFAULT_LOCALE>;

export const PREFIXED_LOCALES = LOCALES.filter((locale): locale is PrefixedLocale => locale !== DEFAULT_LOCALE);

/** BCP-47 tag for `<html lang>`, `hrefLang` and hreflang alternates. */
export const LOCALE_HTML_LANG: Record<Locale, string> = { en: "en", "zh-hans": "zh-Hans" };

/** Open Graph `og:locale`. */
export const LOCALE_OG: Record<Locale, string> = { en: "en_US", "zh-hans": "zh_CN" };

/** Each language's own name, shown by the switcher in that language. */
export const LOCALE_LABEL: Record<Locale, string> = { en: "English", "zh-hans": "简体中文" };

/** Short form of LOCALE_LABEL for the mobile header row, where the full name would push the Menu button off screen. */
export const LOCALE_SHORT_LABEL: Record<Locale, string> = { en: "EN", "zh-hans": "中文" };

/**
 * Amounts, USD, percentages and token quantities are formatted en-US in every locale (zh-Hans compact notation would
 * give 万/亿 instead of K/M). `src/lib/format` never reads the page locale; i18n-isolation.test.ts keeps it that way.
 */
export const NUMBER_LOCALE = "en-US" as const;

export function isLocale(value: unknown): value is Locale {
  return (LOCALES as readonly unknown[]).includes(value);
}
