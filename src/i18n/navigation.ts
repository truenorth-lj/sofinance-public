"use client";

import { usePathname } from "next/navigation";
import type { Locale } from "./config";
import { localeOfPath, stripDefaultLocale, stripLocale } from "./routing";

/**
 * The URL path the visitor sees: `/learn` for English (the proxy's internal `/en/learn` hidden), `/zh-hans/learn` for
 * Chinese. Analytics reports this as `$pathname`, so zh traffic stays visible in PostHog without a locale property.
 */
export function usePublicPathname(): string {
  return stripDefaultLocale(usePathname() ?? "/");
}

/**
 * The page path without any locale (`/learn` for `/learn`, `/en/learn` and `/zh-hans/learn`). For "which page is this"
 * checks such as the active nav item, which must behave the same in every language.
 */
export function usePathnameWithoutLocale(): string {
  return stripLocale(usePathname() ?? "/");
}

/** The page's locale, read from the URL (the only place the locale lives). */
export function useLocale(): Locale {
  return localeOfPath(usePathname() ?? "/");
}
