/**
 * Copy for the historical-average strategy. English, Simplified Chinese and Traditional Chinese.
 * The site routes en and zh-Hans; zh-Hant is the same table so a Traditional surface can use it.
 * None of these strings use backtest, earn, yield, APY or guaranteed.
 */

export type HistoricalCopyLocale = "en" | "zh-hans" | "zh-hant";

export type HistoricalStrategyCopy = {
  label: string;
  explain: string;
  windowLabel: (days: string) => string;
  /** "In range 82% of the past 7 days" */
  inRangeShare: (pct: string, days: string) => string;
  unavailable: string;
};

const EN: HistoricalStrategyCopy = {
  label: "Historical average",
  explain: "Centred on the average hourly close",
  windowLabel: (days) => `${days} days`,
  inRangeShare: (pct, days) => `In range ${pct}% of the past ${days} days`,
  unavailable: "Hourly prices are not available for this window yet",
};

const ZH_HANS: HistoricalStrategyCopy = {
  label: "历史平均",
  explain: "以每小时收盘价的平均值为中心",
  windowLabel: (days) => `${days} 天`,
  inRangeShare: (pct, days) => `过去 ${days} 天里，价格有 ${pct}% 的时间在此区间内`,
  unavailable: "这个窗口还没有每小时价格",
};

const ZH_HANT: HistoricalStrategyCopy = {
  label: "歷史平均",
  explain: "以每小時收盤價的平均值為中心",
  windowLabel: (days) => `${days} 天`,
  inRangeShare: (pct, days) => `過去 ${days} 天裡，價格有 ${pct}% 的時間在此區間內`,
  unavailable: "這個窗口還沒有每小時價格",
};

const TABLES: Record<HistoricalCopyLocale, HistoricalStrategyCopy> = {
  en: EN,
  "zh-hans": ZH_HANS,
  "zh-hant": ZH_HANT,
};

export function historicalStrategyCopy(locale: string): HistoricalStrategyCopy {
  if (locale === "zh-hant" || locale === "zh-Hant") return TABLES["zh-hant"];
  if (locale === "zh-hans" || locale === "zh-Hans") return TABLES["zh-hans"];
  return TABLES.en;
}

export const HISTORICAL_STRATEGY_LOCALES = ["en", "zh-hans", "zh-hant"] as const;
