"use client";

import { usePathname } from "next/navigation";
import { publicPagePath, stripDefaultLocale, stripLocale } from "./routing";

/**
 * The URL path the visitor sees: `/learn` for English (the proxy's internal `/en/learn` hidden), `/zh-hans/learn` for
 * Chinese. Analytics reports this as `$pathname`, so zh traffic stays visible in PostHog without a locale property.
 */
export function usePublicPathname(): string {
  return stripDefaultLocale(usePathname() ?? "/");
}

/**
 * The public page path without any locale (`/learn` for `/learn`, `/en/learn` and `/zh-hans/learn`; `/pools` for the
 * internal `/en/app/rwa-pairs` the server prerenders and for the browser's `/pools` or `/zh-hans/pools`). For "which
 * page is this" checks such as the active nav item and the language switch, which must behave the same in every
 * language and on server and client.
 */
export function usePathnameWithoutLocale(): string {
  return publicPagePath(stripLocale(usePathname() ?? "/"));
}
