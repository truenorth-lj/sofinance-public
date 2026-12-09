/**
 * Copy for the historical-average strategy. The site routes en and zh-Hans only.
 * None of these strings use backtest, earn, yield, APY or guaranteed.
 */

export type HistoricalCopyLocale = "en" | "zh-hans";

export type HistoricalStrategyCopy = {
  label: string;
  explain: string;
  windowLabel: (days: string) => string;
  /** "In range 82% of the past 7 days" */
  inRangeShare: (pct: string, days: string) => string;
  unavailable: string;
  /** "Tight, Standard use the same band." */
  sameBand: (names: string) => string;
  outsideBand: string;
  /** Shown when a Meteora position cap disables a width or narrows a band to 70 bins. */
  binCap: string;
};

const EN: HistoricalStrategyCopy = {
  label: "Historical average",
  explain: "Centred on the average hourly close",
  windowLabel: (days) => `${days} days`,
  inRangeShare: (pct, days) => `In range ${pct}% of the past ${days} days`,
  unavailable: "Hourly prices are not available for this window yet",
  sameBand: (names) => `${names} use the same band.`,
  outsideBand: "The market price is outside this band.",
  binCap: "One position holds at most 70 bins, so a wider band is narrowed or not available to open.",
};

const ZH_HANS: HistoricalStrategyCopy = {
  label: "历史平均",
  explain: "以每小时收盘价的平均值为中心",
  windowLabel: (days) => `${days} 天`,
  inRangeShare: (pct, days) => `过去 ${days} 天里，价格有 ${pct}% 的时间在此区间内`,
  unavailable: "这个窗口还没有每小时价格",
  sameBand: (names) => `${names}是同一区间。`,
  outsideBand: "市价在这个区间之外。",
  binCap: "一个仓位最多容纳 70 个 bin，更宽的区间会被收窄，或暂时无法开仓。",
};

const TABLES: Record<HistoricalCopyLocale, HistoricalStrategyCopy> = {
  en: EN,
  "zh-hans": ZH_HANS,
};

export function historicalStrategyCopy(locale: string): HistoricalStrategyCopy {
  if (locale === "zh-hans" || locale === "zh-Hans") return TABLES["zh-hans"];
  return TABLES.en;
}

export const HISTORICAL_STRATEGY_LOCALES = ["en", "zh-hans"] as const;
