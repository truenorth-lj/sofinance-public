import type { HistoryWindow } from "./historical-coverage";
import type { BaseVenue } from "./venues";

export type PoolVerification = {
  indexer: "geckoterminal";
  coingeckoCoinId: string;
  /** Null when the Base symbol read did not succeed for this token. */
  onchainSymbol: string | null;
};

export type ListedPool = {
  token: string;
  tokenName: string;
  tokenAddress: string;
  quote: string;
  quoteAddress: string;
  venue: BaseVenue;
  dexId: string;
  poolId: string;
  feeTier: string | null;
  feeTierPct: number | null;
  tvlUsd: number;
  volume24hUsd: number | null;
  volumeWindow: "24h";
  note: string;
  verification: PoolVerification;
};

export type PoolListResult = {
  network: "base";
  note: string;
  volumeWindow: "24h";
  minTvlUsd: number;
  onchainCheck: "matched" | "partial" | "unavailable";
  pools: ListedPool[];
};

export type RangePresetId = "tight" | "standard" | "wide";

export type RangeBand = {
  id: RangePresetId;
  name: "Tight" | "Standard" | "Wide";
  targetCoverage: number;
  priceLower: number;
  priceUpper: number;
  inRangeShare: number;
  label: string;
};

export type CustomRange = {
  priceMin: number;
  priceMax: number;
  inRangeShare: number;
  label: string;
};

export type RangeSuggestion = {
  status: "ready" | "insufficient-history" | "stale-series" | "unavailable";
  reason: string | null;
  /** True when the suggestion was built from last-good candles after an upstream miss. */
  stale?: boolean;
  /** Why this answer is incomplete (upstream 429 / timeout) when it is. */
  degraded?: string;
  /** ISO time the hourly candles behind this answer were fetched. Null when no series was served. */
  as_of?: string | null;
  window: HistoryWindow;
  note: string;
  priceUnit: string;
  /** Average of the included US-session closes. This is the coverage centre, not the latest price. */
  center: number | null;
  /** Newest hourly close in the series, shown beside the centre. */
  currentPrice: number | null;
  presets: RangeBand[];
  custom: CustomRange | null;
  session: {
    hoursInWindow: number;
    includedHours: number;
    offHours: number;
    staleNavHours: number;
    offHoursNote: string;
    staleNavNote: string;
  };
};
