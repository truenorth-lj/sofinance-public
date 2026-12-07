import en from "@/i18n/messages/en/common.json";
import zhHans from "@/i18n/messages/zh-hans/common.json";
import type { Locale } from "@/i18n/config";
import { formatSigFigs } from "./format-price";

/** Locales the hint speaks. The site routes `en` and `zh-hans`; Traditional is available for the same sentence. */
export type HintLocale = Locale | "zh-hant";

const ZH_HANT = {
  above: "價格 {price} 高於你的範圍（{lower}–{upper}）",
  below: "價格 {price} 低於你的範圍（{lower}–{upper}）",
} as const;

function template(locale: HintLocale, side: "above" | "below"): string {
  if (locale === "zh-hant") return ZH_HANT[side];
  const catalog = locale === "zh-hans" ? zhHans.positionHealth : en.positionHealth;
  return side === "above" ? catalog.outOfRangeAbove : catalog.outOfRangeBelow;
}

function fill(pattern: string, values: Record<string, string>): string {
  return pattern.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? "");
}

/** "Price 0.9000 is below your range (0.9500–1.050)", and the zh-Hans / zh-Hant equivalents. */
export function outOfRangeHint(locale: HintLocale, side: "above" | "below", price: number, lower: number, upper: number): string {
  return fill(template(locale, side), {
    price: formatSigFigs(price),
    lower: formatSigFigs(lower),
    upper: formatSigFigs(upper),
  });
}
