import en from "@/i18n/messages/en/common.json";
import zhHans from "@/i18n/messages/zh-hans/common.json";
import type { Locale } from "@/i18n/config";
import { formatSigFigs } from "./format-price";

/** Locales the hint speaks. The public site routes `en` and `zh-hans`. */
export type HintLocale = Locale;

type HintPhrases = typeof en.positionHealth;

function phrases(locale: HintLocale): HintPhrases {
  return locale === "zh-hans" ? zhHans.positionHealth : en.positionHealth;
}

function fill(pattern: string, values: Record<string, string>): string {
  return pattern.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? "");
}

/** "Price 0.9000 is below your range (0.9500–1.050)", and the zh-Hans sentence. */
export function outOfRangeHint(locale: HintLocale, side: "above" | "below", price: number, lower: number, upper: number): string {
  const pattern = side === "above" ? phrases(locale).outOfRangeAbove : phrases(locale).outOfRangeBelow;
  return fill(pattern, {
    price: formatSigFigs(price),
    lower: formatSigFigs(lower),
    upper: formatSigFigs(upper),
  });
}

/** The percent is a share of the range width, not a price distance. */
export function nearEdgeHint(locale: HintLocale, side: "above" | "below", distancePct: number): string {
  const pattern = side === "above" ? phrases(locale).nearEdgeAbove : phrases(locale).nearEdgeBelow;
  return fill(pattern, { distancePct: distancePct.toFixed(1) });
}

export function suggestedRangeHint(locale: HintLocale, lower: number, upper: number): string {
  return fill(phrases(locale).suggestedRange, { lower: formatSigFigs(lower), upper: formatSigFigs(upper) });
}

export function historicalCoverageHint(locale: HintLocale, coveragePct: number, days: number): string {
  return fill(phrases(locale).historicalCoverage, { coverage: String(Math.round(coveragePct)), days: String(days) });
}

/**
 * One line on how the suggested range was chosen: history and estimated fees, history only, or the market price
 * (history missing, or the current price outside the history's range). A history band stretched to the current price
 * adds a short second clause.
 */
export function suggestionBasisHint(
  locale: HintLocale,
  range: { basis: "apr-optimized" | "median" | "market" | "market-outside-history"; historyDays?: number; widenedToMarket?: boolean },
): string {
  const copy = phrases(locale);
  const days = String(range.historyDays ?? 30);
  if (range.basis === "market-outside-history") return fill(copy.suggestedBasisMarketOutside, { days });
  if (range.basis === "market") return copy.suggestedBasisMarket;
  const base = fill(range.basis === "apr-optimized" ? copy.suggestedBasisApr : copy.suggestedBasisMedian, { days });
  return range.widenedToMarket ? `${base} · ${copy.suggestedWidened}` : base;
}

export function rebalanceLabel(locale: HintLocale): string {
  return phrases(locale).rebalance;
}

export function viewAlternativeLabel(locale: HintLocale): string {
  return phrases(locale).viewAlternative;
}

type HintFinding = {
  type: string;
  reason: string;
  context?: Record<string, unknown>;
  alternativePool?: { protocol: string };
};

function num(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

/** Catalog sentence for a finding. Falls back to the English reason when the context is incomplete. */
export function healthHintText(locale: HintLocale, finding: HintFinding): string {
  const context = finding.context ?? {};
  const copy = phrases(locale);
  switch (finding.type) {
    case "out-of-range-above":
    case "out-of-range-below": {
      const price = num(context.marketPrice);
      const lower = num(context.lower);
      const upper = num(context.upper);
      if (price !== undefined && lower !== undefined && upper !== undefined) {
        return outOfRangeHint(locale, finding.type === "out-of-range-above" ? "above" : "below", price, lower, upper);
      }
      return finding.reason;
    }
    case "near-edge-above":
    case "near-edge-below": {
      const distancePct = num(context.distancePct);
      if (distancePct === undefined) return finding.reason;
      return nearEdgeHint(locale, finding.type === "near-edge-above" ? "above" : "below", distancePct);
    }
    case "narrow-coverage": {
      const coverage = num(context.coverage);
      if (coverage === undefined) return finding.reason;
      const pct = String(Math.round(coverage * 100));
      const period = typeof context.period === "string" ? context.period : "";
      return period ? fill(copy.coverage, { coverage: pct, period }) : fill(copy.narrowCoverage, { coverage: pct });
    }
    case "dead-pool": {
      const tvl = num(context.tvlUsd);
      const fees = num(context.fees24hUsd);
      if (tvl === undefined || fees === undefined) return finding.reason;
      return fill(copy.deadPool, { tvl: tvl.toFixed(0), fees: fees.toFixed(2) });
    }
    case "better-pool": {
      const current = num(context.currentYield);
      const alternative = num(context.alternativeYield);
      const protocol = finding.alternativePool?.protocol;
      if (current === undefined || alternative === undefined || !current || !protocol) return finding.reason;
      return fill(copy.betterPool, { protocol, ratio: (alternative / current).toFixed(1) });
    }
    default:
      return finding.reason;
  }
}

export function healthActionLabel(locale: HintLocale, type: string): string {
  if (type === "better-pool" || type === "dead-pool") return viewAlternativeLabel(locale);
  return rebalanceLabel(locale);
}
