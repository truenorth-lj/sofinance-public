"use client";

import { useLocale } from "@/i18n/locale-context";
import { HOMEPAGE_COPY, type HomepageCopy } from "@/lib/homepage-copy";

export function useHomepageCopy(): HomepageCopy {
  return HOMEPAGE_COPY[useLocale()];
}
