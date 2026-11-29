"use client";

import { useLocale } from "@/i18n/locale-context";
import { POOLS_COPY, type PoolsCopy } from "./pools-copy";

/** The pools copy of the tree being rendered (client components; server components call `poolsCopy(locale)`). */
export function usePoolsCopy(): PoolsCopy {
  return POOLS_COPY[useLocale()];
}
