import en from "@/i18n/messages/en/common.json";
import zhHans from "@/i18n/messages/zh-hans/common.json";
import type { Locale } from "@/i18n/config";

export type ReclaimCopy = typeof en.reclaimRent;

/** Reclaim rent's words for a locale (the public site routes en and zh-hans); ICU arguments arrive already formatted. */
export function reclaimCopy(locale: Locale): ReclaimCopy {
  return locale === "zh-hans" ? zhHans.reclaimRent : en.reclaimRent;
}

export function fillCopy(pattern: string, values: Record<string, string | number>): string {
  return pattern.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ""));
}
