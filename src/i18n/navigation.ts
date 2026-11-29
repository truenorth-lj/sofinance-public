"use client";

import { usePathname } from "next/navigation";
import { stripLocale } from "./routing";

/**
 * `usePathname()` without the locale segment. Every pathname comparison in components uses this, so the same check
 * works for `/learn`, the internal `/en/learn` the proxy rewrites to, and later `/zh-hans/learn`.
 */
export function usePublicPathname(): string {
  return stripLocale(usePathname() ?? "/");
}
