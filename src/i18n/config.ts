/**
 * Locales the site is routed for. Every page lives under `src/app/[locale]/`; English is served unprefixed (the
 * proxy rewrites `/x` → `/en/x`), other locales under `/<segment>/…`. See sofi-specs/zh-hans-full-site-design.md.
 *
 * Only English is live. `zh-hans` is reserved: its prefix is recognised so `/zh-hans/*` answers a real 404 until a
 * translated area is listed in coverage (A1+), and `/en/*` is never public.
 */
export const DEFAULT_LOCALE = "en" as const;

/** Locales with prerendered pages (`generateStaticParams` of `[locale]/layout.tsx`). */
export const LIVE_LOCALES = [DEFAULT_LOCALE] as const;

/** URL prefixes for non-default locales, live or not. */
export const PREFIXED_LOCALES = ["zh-hans"] as const;

export type LiveLocale = (typeof LIVE_LOCALES)[number];

/** BCP-47 tag for `<html lang>` and hreflang. */
export const LOCALE_HTML_LANG: Record<LiveLocale, string> = { en: "en" };

export function isLiveLocale(value: unknown): value is LiveLocale {
  return (LIVE_LOCALES as readonly unknown[]).includes(value);
}
