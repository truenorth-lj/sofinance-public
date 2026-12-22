import "@/lib/engine-host";
import "server-only";

import { AsyncCache } from "./async-cache";
import { RAYDIUM_POOL_IDS } from "./pool-daily-apr";
import { geckoGate, geckoOhlcvUrl, geckoPoolsUrl, type GeckoNetwork } from "./pool-metrics/gecko";
import { parseGeckoDailyVolumes } from "./pool-daily-apr-math";
import { buildAprBins, lpFeeFraction, sampleConfidence, usdPerRawTokenB } from "./range-apr/build-model";
import { candlesInWindow, averageDailyVolume, dailyVolumesFromHourly, VOLUME_WINDOW_DAYS, type DailyVolumeSample } from "./range-apr/daily-volume";
import { countDataDays } from "./min-data-days";
import { orientCandles, parseGeckoHourlyCandles, type RawCandle } from "./range-apr/gecko-candles";
import { type AddressChain, sameChainAddress } from "@/lib/dex/address-key";
import { binVolumeShares, candlesToTickCandles, type OccupancyResult } from "./range-apr/occupancy";
import { readOnchainPoolLiquidity, type OnchainPoolLiquidity } from "./range-apr/onchain-liquidity";
import { resolvePresetRanges, type PresetTickRange } from "./range-apr/preset-ranges";
import { estimateRangeApr, RANGE_APR_REFERENCE_CAPITAL_USD, type RangeAprInputs } from "./range-apr/range-apr";
import { parseRaydiumPoolEconomics, type PoolEconomics } from "./range-apr/raydium-economics";
import { exactTickFromSqrtPriceX64, sqrtPriceX64ToNumber } from "@sofinance/engine/range-apr/tick-math";
import type { ThrottleGate } from "./range-apr/throttle-gate";
import { fetchJsonOnce } from "./range-apr/upstream-http";
import { feeTotals, invertCandles, type FeeTotals, type PoolHistory, type PoolHistorySource } from "./range-apr/pool-history";
import { SAVED_PRICE_HISTORY_MAX_AGE_MS } from "./rwa-freshness";
import { retryJson, type JsonResult, type RetryOptions } from "./range-apr/upstream-retry";
import { geckoGatedJson } from "./pool-metrics/gecko-fetch";
import { logSafeError, logSafeWarn } from "./safe-error-log";
import type { OccupancySource, PoolRangeAprPayload, VolumeSource } from "./range-apr/types";
import type { Connection } from "@solana/web3.js";
import { NotRaydiumClmmPoolError } from "./range-apr/not-clmm-pool";

const RANGE_APR_LABEL = "Est. fee APR";
const SOLANA_CLMM_CHAIN_SOURCE = "Solana RPC: CLMM pool account + tick arrays (liquidity per price bin)";

export const RANGE_APR_ASSUMPTIONS = [
  `Estimate, not a prediction. Uses the last ${VOLUME_WINDOW_DAYS} complete UTC days of pool volume (GeckoTerminal, current day excluded) against the pool's liquidity right now (on-chain tick arrays).`,
  "Fees = volume that traded inside your range × pool fee rate × the share LPs keep (Raydium keeps protocol + fund cuts) × your share of the liquidity in each price bin.",
  "Volume only counts while the price is inside your range, using hourly price history; time out of range collects nothing.",
  "Assumes volume, other LPs' liquidity and prices behave like the recent past. Excludes impermanent loss, rewards, swap and rent costs.",
  `Rate shown for a ~$${RANGE_APR_REFERENCE_CAPITAL_USD} deposit; larger deposits dilute their own share of the fees.`,
].join(" ");

const ECONOMICS_TTL_MS = 30 * 60_000;
const CHAIN_TTL_MS = 30_000;
const FAILURE_TTL_MS = 15_000;
/**
 * A profile without price history is re-checked after this long: long enough that a throttled upstream is not
 * hammered (and GeckoTerminal's cooldown can pass), short enough to self-heal within a minute.
 */
const DEGRADED_TTL_MS = 45_000;
/** A profile rebuilt from an older good one (upstream failed just now) is re-checked after a minute. */
const STALE_TTL_MS = 60_000;
/** Price history from an earlier good fetch may stand in for a failed one for this long (48h, shared with the cron). */
const STALE_GOOD_MAX_MS = SAVED_PRICE_HISTORY_MAX_AGE_MS;
/** The last good profile may stand in for failed pool economics (fee, TVL, token amounts) for this long. */
const STALE_ECONOMICS_MAX_MS = 6 * 3_600_000;
const UPSTREAM_TIMEOUT_MS = 5_000;
/**
 * Shared Data Cache (Vercel): successful upstream responses are stored for all instances and survive cold
 * starts, and an expired entry is served stale while it revalidates, so a 429 on revalidation costs nothing.
 * Candles of past hours never change, so a long window is safe; the current partial hour is the only drift.
 */
const HOURLY_REVALIDATE_S = 30 * 60;
const DAILY_REVALIDATE_S = 60 * 60;
const ECONOMICS_REVALIDATE_S = 5 * 60;
/** The shared GeckoTerminal gate (one per instance for every pool-metrics path, see `pool-metrics/gecko.ts`). */

export type VolumeProfile = {
  observedAt?: { economics: string; daily: string | null; hourly: string | null };
  /**
   * Pool fee, TVL, prices and token amounts. Null only on a live stand-in when economics could not be read and no
   * recent last-good profile exists: assembly then ships a degraded payload with no estimates and no guessed figures.
   * The cron loader (`loadVolumeProfile`) still throws instead of returning null.
   */
  economics: PoolEconomics | null;
  /** Protocol whose published economics back the `protocol-7d` volume fallback (e.g. "raydium-clmm"). */
  protocol?: string;
  /** `source` defaults to GeckoTerminal daily candles. */
  daily: { avgDailyVolumeUsd: number; days: number; source?: VolumeSource; dayVolumes?: DailyVolumeSample["dayVolumes"] } | null;
  candles: RawCandle[] | null;
  sources: string[];
  /** Why upstream pieces were missing (diagnosis; shown in the payload). */
  issues: string[];
  /** Built from an earlier good fetch because the latest one failed. */
  stale?: boolean;
  /** The pool's economics (fee, TVL) could not be read just now: they come from the last good profile (see `stale`). */
  economicsStale?: boolean;
  /** When the good profile this one stands in for was read (set on both kinds of stand-in). */
  standInSinceMs?: number;
  /** Volume and fees over the window from a history source that publishes fees, for cross-checks. */
  feeTotals?: FeeTotals;
  /**
   * Daily volume derived from the GeckoTerminal hourly candles (token volume x the quote token's USD price), kept
   * aside when the daily candles failed and the protocol publishes no 7-day volume. Used only when no recent
   * last-good daily volume can stand in (see the resilient loader below).
   */
  hourlyDailyFallback?: NonNullable<VolumeProfile["daily"]>;
};

/**
 * Hourly price history is what places volume on bins; without it no estimate is trustworthy. A pool that
 * traded nothing in the window (daily volume known and zero) legitimately has no candles: that is "no
 * history needed" rather than "history missing", and its estimate is an honest 0%.
 */
export function hasPriceHistory(profile: Pick<VolumeProfile, "candles" | "daily">): boolean {
  if (profile.candles === null) return false;
  return profile.candles.length > 0 || profile.daily?.avgDailyVolumeUsd === 0;
}

/**
 * How long a loaded profile is reused. Shared by every venue's cache. A profile that stands in for failed economics is
 * re-checked as soon as a failure would have been (FAILURE_TTL_MS), so one bad read never pins old numbers.
 */
export const profileTtl = (profile: VolumeProfile) =>
  !hasPriceHistory(profile) || volumeMissing(profile) ? DEGRADED_TTL_MS
    : profile.economicsStale ? FAILURE_TTL_MS : profile.stale ? STALE_TTL_MS : ECONOMICS_TTL_MS;

/** No daily volume and no published 7-day volume: the payload can only be degraded (no estimates). */
export function volumeMissing(profile: Pick<VolumeProfile, "daily" | "economics">): boolean {
  return profile.economics === null || (profile.daily === null && profile.economics.weekVolumeUsd === null);
}

/** Live read: economics missing and nothing recent to stand in. Cron loaders still throw this instead. */
export function isPoolEconomicsUnavailable(error: unknown): boolean {
  return error instanceof Error && /^Pool economics unavailable from /.test(error.message);
}

function economicsUnavailableProfile(error: unknown, protocol?: string): VolumeProfile {
  const reason = error instanceof Error ? error.message : "Pool economics unavailable";
  return {
    economics: null, protocol, daily: null, candles: null, sources: [],
    issues: [reason, "pool economics unavailable"],
  };
}

const volumeCache = new AsyncCache<VolumeProfile>({ ttlMs: ECONOMICS_TTL_MS, failureTtlMs: FAILURE_TTL_MS, ttlFor: profileTtl });
const chainCache = new AsyncCache<OnchainPoolLiquidity>({ ttlMs: CHAIN_TTL_MS, failureTtlMs: FAILURE_TTL_MS });
const lastGoodProfiles = new Map<string, { atMs: number; profile: VolumeProfile }>();

export function clearPoolRangeAprCache() {
  volumeCache.clear();
  chainCache.clear();
  lastGoodProfiles.clear();
}

export type FetchPoolRangeAprOptions = {
  fetcher?: typeof fetch;
  connection?: Connection;
  nowSeconds?: number;
  bypassCache?: boolean;
  /** Retry tuning for upstream calls (tests pass a no-op `sleep`). */
  retry?: RetryOptions;
  /** GeckoTerminal throttle gate (tests pass their own so cooldown state does not leak). */
  gate?: ThrottleGate;
};

/**
 * Where pool-level economics (fee rate, TVL, token amounts, fee cuts) come from. Defaults to Raydium API v3;
 * other protocols pass their own parser into the same `PoolEconomics` shape, or a `load` function when the
 * economics are not one JSON GET.
 */
type EconomicsSourceBase = {
  name: string;
  /** Protocol id recorded with the `protocol-7d` volume fallback. */
  protocol: string;
  source: string;
};
/** One JSON GET parsed into `PoolEconomics` (HTTP protocol APIs). */
export type HttpPoolEconomicsSource = EconomicsSourceBase & {
  url: (encodedPoolId: string) => string; parse: (body: unknown) => PoolEconomics | null; load?: never;
};
/** Anything else (on-chain fee + indexer TVL, loaded without a single JSON GET). */
export type LoadedPoolEconomicsSource = EconomicsSourceBase & {
  load: (poolId: string, fetcher: typeof fetch, signal?: AbortSignal, upstream?: EconomicsUpstream) => Promise<PoolEconomics | null>; url?: never; parse?: never;
};
/** What a loaded economics source gets so its GeckoTerminal reads share the profile's gate and retry tuning. */
export type EconomicsUpstream = { gate?: ThrottleGate; retry?: RetryOptions };
export type PoolEconomicsSource = HttpPoolEconomicsSource | LoadedPoolEconomicsSource;

export const RAYDIUM_ECONOMICS_SOURCE: HttpPoolEconomicsSource = {
  name: "Raydium",
  protocol: "raydium-clmm",
  url: (id) => `${RAYDIUM_POOL_IDS}?ids=${id}`,
  parse: parseRaydiumPoolEconomics,
  source: `${RAYDIUM_POOL_IDS} (feeRate, TVL, token amounts, fee cuts)`,
};

type UpstreamOptions = Pick<FetchPoolRangeAprOptions, "retry" | "gate"> & {
  economics?: PoolEconomicsSource;
  /** GeckoTerminal network for the candles (default solana). */
  network?: GeckoNetwork;
  /**
   * One GeckoTerminal call instead of two: daily volume from the hourly candles at this token USD price
   * (see `dailyVolumesFromHourly`; same-value pairs only). Robinhood Chain uses it to fit its call budget.
   */
  dailyFromHourly?: { tokenPriceUsd: number; createdAtSeconds?: number };
  /**
   * Volume and hourly price history from somewhere other than GeckoTerminal. When set, no
   * GeckoTerminal call is made; a loader error (e.g. HTTP 429) fails the whole profile.
   */
  history?: PoolHistorySource;
};

/** Next's Data Cache hint; ignored by injected test fetchers. */
const cached = (revalidateSeconds: number, signal?: AbortSignal): RequestInit => ({ next: { revalidate: revalidateSeconds }, ...(signal ? { signal } : {}) });

export async function loadVolumeProfile(
  poolId: string, fetcher: typeof fetch, nowSeconds: number, upstream: UpstreamOptions = {},
): Promise<VolumeProfile> {
  const network = upstream.network ?? "solana";
  const geckoBase = geckoPoolsUrl(network);
  const gate = upstream.gate ?? geckoGate;
  const retryOptions = { attempts: 3, baseDelayMs: 300, maxDelayMs: 1_500, ...upstream.retry };
  const signal = upstream.retry?.signal;
  const observed = async (result: Promise<JsonResult>) => ({ ...(await result), observedAt: new Date().toISOString() });
  const economicsSource = upstream.economics ?? RAYDIUM_ECONOMICS_SOURCE;
  const getRaydium = (url: string) => observed(
    retryJson(() => fetchJsonOnce(fetcher, url, UPSTREAM_TIMEOUT_MS, cached(ECONOMICS_REVALIDATE_S, signal)), retryOptions));
  const getGecko = (url: string, revalidateSeconds: number) => observed(getGeckoRaw(url, revalidateSeconds));
  const getGeckoRaw = (url: string, revalidateSeconds: number): Promise<JsonResult> =>
    geckoGatedJson(fetcher, url, { gate, timeoutMs: UPSTREAM_TIMEOUT_MS, init: cached(revalidateSeconds, signal), retry: retryOptions });
  const loadEconomics = async (): Promise<{ economics: PoolEconomics | null; observedAt: string }> => {
    if (economicsSource.load) {
      const economics = await economicsSource.load(poolId, fetcher, signal, { gate, retry: retryOptions }).catch(() => null);
      return { economics, observedAt: new Date().toISOString() };
    }
    const ids = await getRaydium(economicsSource.url(encodeURIComponent(poolId)));
    return { economics: ids.ok ? economicsSource.parse(ids.body) : null, observedAt: ids.observedAt };
  };
  if (upstream.history) {
    const [ids, history] = await Promise.all([loadEconomics(), upstream.history.load(poolId, fetcher, nowSeconds, signal)]);
    if (!ids.economics) throw new Error(`Pool economics unavailable from ${economicsSource.name}`);
    return profileFromHistory(ids.economics, ids.observedAt, economicsSource, history);
  }
  const fromHourly = upstream.dailyFromHourly;
  const [ids, daily, hourly] = await Promise.all([
    loadEconomics(),
    fromHourly ? null : getGecko(geckoOhlcvUrl(network, poolId, "day", { limit: 30, currency: "usd" }), DAILY_REVALIDATE_S),
    getGecko(geckoOhlcvUrl(network, poolId, "hour", { limit: 200, currency: "token" }), HOURLY_REVALIDATE_S),
  ]);
  const economics = ids.economics;
  if (!economics) throw new Error(`Pool economics unavailable from ${economicsSource.name}`);
  const sources = [economicsSource.source];
  const issues: string[] = [];
  const parsedHourly = hourly.ok ? parseGeckoHourlyCandles(hourly.body) : null;
  const candles: RawCandle[] | null = parsedHourly ? orientCandles(network, parsedHourly, economics.mintA, economics.mintB) : null;
  let dailySample: VolumeProfile["daily"] = null, dailyObservedAt: string | null = null;
  if (daily) {
    dailySample = daily.ok ? averageDailyVolume(parseGeckoDailyVolumes(daily.body), nowSeconds) : null;
    if (dailySample) { sources.push(`${geckoBase}/{pool}/ohlcv/day (USD volume)`); dailyObservedAt = daily.observedAt; }
    else issues.push(`GeckoTerminal daily candles: ${daily.ok ? "no complete days" : daily.reason}`);
  } else if (fromHourly && candles) {
    dailySample = averageDailyVolume(dailyVolumesFromHourly(candles, fromHourly.tokenPriceUsd), nowSeconds, undefined, fromHourly.createdAtSeconds);
    if (dailySample) { sources.push(`${geckoBase}/{pool}/ohlcv/hour (daily USD volume: token volume x token USD price)`); dailyObservedAt = hourly.observedAt; }
    else issues.push("GeckoTerminal hourly candles: no complete days");
  }
  if (hourly.ok) {
    if (candles) sources.push(`${geckoBase}/{pool}/ohlcv/hour (price path, token currency)`);
    else issues.push("GeckoTerminal hourly candles: unusable response");
  } else {
    issues.push(`GeckoTerminal hourly candles: ${hourly.reason}`);
  }
  if (daily && !dailySample) {
    logSafeError("Range APR: daily volume unavailable", {
      poolId, protocol: economicsSource.protocol, reason: daily.ok ? "no complete days" : daily.reason,
      ...(daily.ok || daily.status === undefined ? {} : { status: daily.status }),
    });
  }
  // Daily candles failed and the protocol publishes no 7-day volume (e.g. Byreal): the hourly candles can still
  // give the daily USD volume, the same way Robinhood Chain derives it (dailyVolumesFromHourly). Only for a
  // same-value pair, where the quote token's USD price prices every trade; listed pools are same-asset pairs.
  let hourlyDailyFallback: VolumeProfile["hourlyDailyFallback"];
  if (!dailySample && daily && economics.weekVolumeUsd === null && parsedHourly && candles?.length) {
    const quotePriceUsd = geckoQuotePriceUsd(economics, parsedHourly.quoteAddress, network);
    const derived = quotePriceUsd === null ? null
      : averageDailyVolume(dailyVolumesFromHourly(parsedHourly.candles, quotePriceUsd), nowSeconds);
    if (derived) {
      hourlyDailyFallback = { ...derived, source: "geckoterminal-daily" };
    }
  }
  return {
    economics, protocol: economicsSource.protocol, daily: dailySample, candles, sources, issues,
    ...(hourlyDailyFallback ? { hourlyDailyFallback } : {}),
    observedAt: { economics: ids.observedAt, daily: dailyObservedAt, hourly: candles?.length ? hourly.observedAt : null },
  };
}

/** A profile from an injected history source: candles oriented to the economics' B per A, plus the window's fee totals. */
export function profileFromHistory(
  economics: PoolEconomics, economicsObservedAt: string, economicsSource: Pick<PoolEconomicsSource, "source" | "protocol">, history: PoolHistory,
): VolumeProfile {
  const issues = [...history.issues];
  let candles = history.candles;
  if (candles) {
    if (history.baseMint === economics.mintA && history.quoteMint === economics.mintB) { /* already B per A */ }
    else if (history.baseMint === economics.mintB && history.quoteMint === economics.mintA) candles = invertCandles(candles);
    else { candles = null; issues.push("hourly candles: mints do not match the pool"); }
  }
  return {
    economics, protocol: economicsSource.protocol, daily: history.daily, candles,
    ...(history.dailyPoints.length ? { feeTotals: feeTotals(history.dailyPoints) } : {}),
    sources: [economicsSource.source, ...history.sources], issues,
    observedAt: { economics: economicsObservedAt, daily: history.observedAt.daily, hourly: candles?.length ? history.observedAt.hourly : null },
  };
}

/**
 * USD price of the token GeckoTerminal lists as the pool's quote: its hourly currency=token volume is in quote-token
 * units. Token prices come from the pool's TVL and token amounts (the model's usdPerRawTokenB). Null when the quote
 * token is neither pool mint or the amounts cannot price it.
 */
function geckoQuotePriceUsd(
  economics: Pick<PoolEconomics, "tvlUsd" | "mintAmountA" | "mintAmountB" | "price" | "decimalsB" | "mintA" | "mintB">,
  quoteAddress: string | null, network: GeckoNetwork,
): number | null {
  if (!quoteAddress) return null;
  const usdPerRawB = usdPerRawTokenB({
    tvlUsd: economics.tvlUsd, mintAmountA: economics.mintAmountA, mintAmountB: economics.mintAmountB,
    priceBPerA: economics.price, decimalsB: economics.decimalsB,
  });
  if (usdPerRawB === null) return null;
  const usdPerB = usdPerRawB * 10 ** economics.decimalsB;
  const chain: AddressChain = network;
  if (sameChainAddress(chain, quoteAddress, economics.mintB)) return usdPerB;
  // Price is B per A, so one A is worth `price` B.
  if (sameChainAddress(chain, quoteAddress, economics.mintA)) return usdPerB * economics.price;
  return null;
}

/** Fill a profile whose daily volume is missing from the last good daily volume (< 48 h) or the hourly fallback. */
function withFallbackDailyVolume(poolId: string, fresh: VolumeProfile, nowMs: number): VolumeProfile {
  if (!volumeMissing(fresh)) return fresh;
  const last = lastGoodProfiles.get(poolId);
  if (last?.profile.daily && nowMs - last.atMs <= STALE_GOOD_MAX_MS) {
    const minutes = Math.round((nowMs - last.atMs) / 60_000);
    return {
      ...fresh,
      daily: last.profile.daily,
      issues: [...fresh.issues, "daily volume unavailable now; using the daily volume cached " + minutes + " min ago"],
      stale: true, standInSinceMs: last.atMs,
    };
  }
  if (fresh.hourlyDailyFallback) {
    return {
      ...fresh,
      daily: fresh.hourlyDailyFallback,
      sources: [...fresh.sources, "GeckoTerminal hourly candles (daily USD volume: token volume x token USD price)"],
      issues: [...fresh.issues, "daily candles unavailable; daily volume derived from the hourly candles"],
    };
  }
  return fresh;
}

/**
 * `loadVolumeProfile` with stale-if-error, for every venue:
 *  - when this fetch lost its price history but an earlier one for the same pool (< 48 h) had it, keep the old
 *    history/volume with fresh economics instead of degrading;
 *  - when the pool's economics (fee, TVL) cannot be read at all, serve the last good profile (< `STALE_ECONOMICS_MAX_MS`)
 *    marked stale ("Data delayed") instead of failing the request. Older than that, or with none, return a profile
 *    with `economics: null` so assembly ships a degraded 200 (no estimates, no guessed TVL/APR) instead of a 503.
 *  - when this fetch lost only its daily volume (price history present) the last good daily volume (< 48 h) stands
 *    in, marked stale; else the daily volume derived from the hourly candles does. A profile left without volume is
 *    never remembered as good, so it cannot replace a usable last-good daily volume.
 * A stand-in profile is not remembered as good, so the age bound keeps counting from the last real read.
 */
export async function loadVolumeProfileResilient(
  poolId: string, fetcher: typeof fetch, nowSeconds: number, upstream: UpstreamOptions = {},
): Promise<VolumeProfile> {
  const nowMs = nowSeconds * 1000;
  let fresh: VolumeProfile;
  try {
    fresh = await loadVolumeProfile(poolId, fetcher, nowSeconds, upstream);
  } catch (error) {
    const last = lastGoodProfiles.get(poolId);
    if (upstream.retry?.signal?.aborted) throw error;
    if (last && nowMs - last.atMs <= STALE_ECONOMICS_MAX_MS) {
      const minutes = Math.round((nowMs - last.atMs) / 60_000);
      logSafeError("Range APR: pool data unavailable, serving the last good profile", { poolId, minutes, error });
      return {
        ...last.profile,
        issues: [...last.profile.issues, `pool data unavailable now; using the profile cached ${minutes} min ago`],
        stale: true, economicsStale: true, standInSinceMs: last.atMs,
      };
    }
    if (!isPoolEconomicsUnavailable(error)) throw error;
    logSafeWarn("Range APR: pool economics unavailable", {
      poolId, protocol: upstream.economics?.protocol, error,
    });
    return economicsUnavailableProfile(error, upstream.economics?.protocol);
  }
  if (hasPriceHistory(fresh)) {
    if (!volumeMissing(fresh)) {
      lastGoodProfiles.set(poolId, { atMs: nowMs, profile: fresh });
      return fresh;
    }
    return withFallbackDailyVolume(poolId, fresh, nowMs);
  }
  const last = lastGoodProfiles.get(poolId);
  if (!last || nowMs - last.atMs > STALE_GOOD_MAX_MS) return withFallbackDailyVolume(poolId, fresh, nowMs);
  const minutes = Math.round((nowMs - last.atMs) / 60_000);
  return {
    ...fresh,
    daily: fresh.daily ?? last.profile.daily ?? fresh.hourlyDailyFallback ?? null,
    candles: last.profile.candles,
    sources: last.profile.sources,
    issues: [...fresh.issues, `using price history cached ${minutes} min ago`],
    stale: true, standInSinceMs: last.atMs,
  };
}

type Volume = { avgDailyVolumeUsd: number; days: number; source: VolumeSource; protocol?: string; dayVolumes?: DailyVolumeSample["dayVolumes"] };

/**
 * Average daily volume, in order: GeckoTerminal daily candles (the complete days that exist, up to 7: D4), then
 * the protocol's own published 7-day volume. Snapshots saved before this label fix say "raydium-7d".
 */
function pickVolume(profile: Pick<VolumeProfile, "daily" | "economics" | "protocol">): Volume | null {
  if (profile.daily) {
    const { avgDailyVolumeUsd, days, source, dayVolumes } = profile.daily;
    return { avgDailyVolumeUsd, days, source: source ?? "geckoterminal-daily", ...(dayVolumes ? { dayVolumes } : {}) };
  }
  const week = profile.economics?.weekVolumeUsd ?? null;
  return week === null ? null : { avgDailyVolumeUsd: week / 7, days: 7, source: "protocol-7d", protocol: profile.protocol ?? "raydium-clmm" };
}

/** On-chain UI price (B per 1 A) from sqrtPriceX64. Used when economics are missing so the payload does not invent a USD price. */
function uiPriceFromChain(chain: Pick<OnchainPoolLiquidity, "sqrtPriceX64" | "decimalsA" | "decimalsB">): number {
  const sqrt = sqrtPriceX64ToNumber(chain.sqrtPriceX64);
  return sqrt * sqrt * 10 ** (chain.decimalsA - chain.decimalsB);
}

/**
 * Ranges from the chain read, every estimate unavailable, TVL left null. No APR, TVL or USD price is filled in.
 */
function assembleDegradedWithoutEconomics(
  poolId: string, profile: VolumeProfile, chain: OnchainPoolLiquidity, nowSeconds: number, options: AssembleOptions,
): PoolRangeAprPayload {
  const currentSqrt = sqrtPriceX64ToNumber(chain.sqrtPriceX64);
  const currentPrice = uiPriceFromChain(chain);
  if (!(currentPrice > 0) || !Number.isFinite(currentPrice)) throw new Error("Pool price unavailable");
  const bins = buildAprBins(chain.bins, null, 0, chain.tickCurrent, chain.tickSpacing);
  const presets = (options.presets ?? resolvePresetRanges(chain)).map((range) => ({
    ...range,
    estimate: { status: "unavailable" as const, reason: "degraded-data" as const },
  }));
  return {
    poolId,
    fetchedAt: new Date(nowSeconds * 1000).toISOString(),
    label: RANGE_APR_LABEL,
    assumptions: options.assumptions ?? RANGE_APR_ASSUMPTIONS,
    pool: {
      tickSpacing: chain.tickSpacing, tickCurrent: chain.tickCurrent,
      currentPrice,
      decimalsA: chain.decimalsA, decimalsB: chain.decimalsB,
      // Unknown without economics: degraded estimates never read these, and TVL stays null rather than a guessed figure.
      feeRate: 0, lpFeeFraction: 0, tvlUsd: null,
    },
    model: { bins, currentSqrt, usdPerRawB: 0, avgDailyVolumeUsd: 0 },
    sample: {
      days: VOLUME_WINDOW_DAYS, volumeSource: "geckoterminal-daily", occupancySource: "current-price",
      candleCount: 0, unplacedVolumePct: 0, confidence: "low", degraded: true,
      issues: profile.issues.includes("pool economics unavailable") ? profile.issues : [...profile.issues, "pool economics unavailable"],
    },
    referenceCapitalUsd: RANGE_APR_REFERENCE_CAPITAL_USD,
    presets,
    sources: [...profile.sources, options.chainSource ?? SOLANA_CLMM_CHAIN_SOURCE],
    published: { dayFeeApr: null, weekFeeApr: null },
  };
}

type AssembleOptions = {
  rebase?: boolean;
  /** Candidate ranges to price; defaults to the Solana CLMM presets (`resolvePresetRanges`). */
  presets?: readonly PresetTickRange[];
  /** Source line for the liquidity read (defaults to the Solana CLMM one). */
  chainSource?: string;
  /** Assumptions copy (defaults to the Raydium wording). */
  assumptions?: string;
};

/** Pure assembly of the cached upstream pieces into the wire payload. Exported for tests. */
export function assemblePoolRangeApr(
  poolId: string, profile: VolumeProfile, chain: OnchainPoolLiquidity, nowSeconds: number,
  options: AssembleOptions = {},
): PoolRangeAprPayload {
  const { economics } = profile;
  if (!economics) return assembleDegradedWithoutEconomics(poolId, profile, chain, nowSeconds, options);
  const picked = pickVolume(profile);
  // No daily volume, no fallback and no published 7-day volume: ship the ranges with no estimate (degraded), the
  // same answer as missing hourly price history, instead of failing the request with a 503.
  const volume: Volume = picked ?? { avgDailyVolumeUsd: 0, days: VOLUME_WINDOW_DAYS, source: "geckoterminal-daily" };
  const usdPerRawB = usdPerRawTokenB({
    tvlUsd: economics.tvlUsd, mintAmountA: economics.mintAmountA, mintAmountB: economics.mintAmountB,
    priceBPerA: economics.price, decimalsB: chain.decimalsB,
  });
  if (usdPerRawB === null) throw new Error("Pool TVL unavailable");

  const windowCandles = profile.candles
    ? candlesInWindow(profile.candles, nowSeconds, volume.days)
    : [];
  const occupancy: OccupancyResult | null = windowCandles.length > 0
    ? binVolumeShares(
      candlesToTickCandles(windowCandles, {
        decimalsA: chain.decimalsA, decimalsB: chain.decimalsB, feeRate: economics.feeRate,
        currentExactTick: exactTickFromSqrtPriceX64(chain.sqrtPriceX64), rebase: options.rebase,
      }),
      chain.bins, chain.tickSpacing,
    )
    : null;
  const occupancySource: OccupancySource = occupancy ? "hourly-candles" : "current-price";
  const unplacedVolumePct = occupancy ? occupancy.outsideShare * 100 : 0;
  const bins = buildAprBins(chain.bins, occupancy, volume.avgDailyVolumeUsd, chain.tickCurrent, chain.tickSpacing);
  const currentSqrt = sqrtPriceX64ToNumber(chain.sqrtPriceX64);
  const fraction = lpFeeFraction(economics.protocolFeeRate, economics.fundFeeRate);
  const inputs: RangeAprInputs = {
    tickSpacing: chain.tickSpacing, bins, currentSqrt, usdPerRawB, feeRate: economics.feeRate,
    lpFeeFraction: fraction, avgDailyVolumeUsd: volume.avgDailyVolumeUsd, capitalUsd: RANGE_APR_REFERENCE_CAPITAL_USD,
    poolTvlUsd: economics.tvlUsd,
  };
  // Without price history there is nothing to place volume on, so the number would be a guess that depends on
  // which upstream happened to answer. Ship the ranges but no estimate ("degraded-data"): the client never
  // ranks, headlines or highlights them (see `docs/rwa-range-apr.md`).
  // The exception is a pool that traded nothing in the window: no volume to place, an honest 0%.
  const idle = occupancy === null && hasPriceHistory(profile);
  const degraded = picked === null || (occupancy === null && !idle);
  const presets = (options.presets ?? resolvePresetRanges(chain)).map((range) => ({
    ...range,
    estimate: degraded
      ? { status: "unavailable" as const, reason: "degraded-data" as const }
      : estimateRangeApr(inputs, range),
  }));
  return {
    poolId,
    fetchedAt: new Date(nowSeconds * 1000).toISOString(),
    label: RANGE_APR_LABEL,
    assumptions: options.assumptions ?? RANGE_APR_ASSUMPTIONS,
    pool: {
      tickSpacing: chain.tickSpacing, tickCurrent: chain.tickCurrent, currentPrice: economics.price,
      decimalsA: chain.decimalsA, decimalsB: chain.decimalsB, feeRate: economics.feeRate,
      lpFeeFraction: fraction, tvlUsd: economics.tvlUsd,
    },
    model: { bins, currentSqrt, usdPerRawB, avgDailyVolumeUsd: volume.avgDailyVolumeUsd },
    sample: {
      days: volume.days,
      // Days the pool traded and had TVL (`countDataDays`, the calculator's count): kept for the day count.
      ...(volume.dayVolumes ? { dataDays: countDataDays(volume.dayVolumes.map((day) => ({ volumeUsd: day.volumeUsd, tvlUsd: economics.tvlUsd }))) } : {}),
      volumeSource: volume.source, ...(volume.protocol ? { volumeProtocol: volume.protocol } : {}), occupancySource,
      candleCount: windowCandles.length,
      unplacedVolumePct,
      confidence: sampleConfidence({
        days: volume.days, volumeSource: volume.source, occupancySource, unplacedVolumePct, candleCount: windowCandles.length,
      }),
      degraded,
      ...(profile.stale && !degraded ? { priceHistoryStale: true } : {}),
      ...(profile.stale && !degraded && profile.standInSinceMs !== undefined
        ? { priceHistoryStaleSince: new Date(profile.standInSinceMs).toISOString() } : {}),
      issues: picked === null ? [...profile.issues, "pool volume unavailable"]
        : idle ? [...profile.issues, "no trades in the sample window"] : profile.issues,
    },
    referenceCapitalUsd: RANGE_APR_REFERENCE_CAPITAL_USD,
    presets,
    sources: [...profile.sources, options.chainSource ?? SOLANA_CLMM_CHAIN_SOURCE],
    published: { dayFeeApr: economics.dayFeeApr, weekFeeApr: economics.weekFeeApr },
  };
}

export async function fetchPoolRangeApr(
  poolId: string, options: FetchPoolRangeAprOptions = {},
): Promise<PoolRangeAprPayload> {
  const fetcher = options.fetcher ?? fetch;
  const nowSeconds = options.nowSeconds ?? Math.floor(Date.now() / 1000);
  const loadProfile = () => loadVolumeProfileResilient(poolId, fetcher, nowSeconds, { retry: options.retry, gate: options.gate });
  const loadChain = () => readOnchainPoolLiquidity(poolId, options.connection);
  const [profile, chain] = await Promise.allSettled(options.bypassCache
    ? [loadProfile(), loadChain()]
    : [volumeCache.get(poolId, loadProfile), chainCache.get(poolId, loadChain)]);
  // Not a Raydium CLMM pool wins over any volume failure: the caller answers "not tracked", not an outage.
  if (chain.status === "rejected" && chain.reason instanceof NotRaydiumClmmPoolError) throw chain.reason;
  if (profile.status === "rejected") throw profile.reason;
  if (chain.status === "rejected") throw chain.reason;
  return assemblePoolRangeApr(poolId, profile.value, chain.value, nowSeconds);
}

