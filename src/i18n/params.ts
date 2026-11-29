import { DEFAULT_LOCALE, isLocale, type Locale } from "./config";

/** The `[locale]` route param as a Locale. The layout already 404s anything else; English is only a type-safe fallback. */
export async function paramsLocale(params: Promise<{ locale: string }>): Promise<Locale> {
  const { locale } = await params;
  return isLocale(locale) ? locale : DEFAULT_LOCALE;
}
