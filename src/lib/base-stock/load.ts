import "@/lib/engine-host";
import "server-only";

import { AsyncCache } from "@/lib/async-cache";
import { geckoGate, geckoOhlcvUrl, geckoPoolUrl } from "@/lib/pool-metrics/gecko";
import { geckoGatedJson, isGeckoRateLimited } from "@/lib/pool-metrics/gecko-fetch";
import { parseGeckoHourlyCandles } from "@/lib/range-apr/gecko-candles";
import { ThrottleGate } from "@/lib/range-apr/throttle-gate";
import { FEE_NOTE, OFF_HOURS_NOTE, STALE_NAV_NOTE } from "./copy";
import { readOnchainSymbols } from "./erc20-symbol";
import {
  collectBaseStockBodies, fetchSearchBodies, FREE_TIER_PAGE_CAP, GECKO_FAILURE_BACKOFF_BASE_MS,
  WALK_DEADLINE_MS, type WalkDeps,
} from "./gecko-walk";
import type { HistoryWindow, HourlyClose } from "./historical-coverage";
import { assembleListedPools, isCoinbaseStock, parseGeckoPoolPage, type GeckoToken } from "./parse";
import { readSwapFees } from "./swap-fee";
import { suggestFromCloses } from "./suggest-range";
import type { ListedPool, PoolListResult, RangeSuggestion } from "./types";
import { canonicalStockSymbol, EXPECTED_C_STOCKS, QUOTE_ASSETS, venueForDex } from "./venues";

const HOURLY_LIMIT = 1000;
/** A fresh list is served as-is. After this, the last list is served while a refresh runs. */
export const BASE_STOCK_LIST_FRESH_MS = 30 * 60_000;
const LIST_FRESH_MS = BASE_STOCK_LIST_FRESH_MS;
/** A walk that missed calls stays fresh only this long, then the next request refreshes in the background. */
const PARTIAL_RETRY_MS = 15_000;
const LIST_REVALIDATE_SECONDS = 6 * 60 * 60;
const CANDLE_TTL_MS = 30 * 60_000;
const FAILURE_TTL_MS = 15_000;
/** Last good candles may stand in for a transient 429 / cooldown / timeout for this long. */
const CANDLE_STALE_MAX_MS = 48 * 3_600_000;
const DEFAULT_MIN_TVL_USD = 1_000;
const POOL_ID = /^0x(?:[0-9a-fA-F]{40}|[0-9a-fA-F]{64})$/;
const UNAVAILABLE = "Price history is temporarily unavailable. Retry shortly.";

function staleCandleReason(asOf: string): string {
  return `These range prices are from last-good hourly candles fetched at ${asOf}. Live price history was temporarily unavailable, so the figures may be out of date.`;
}

type Deps = WalkDeps & {
  gate?: ThrottleGate;
  nowSeconds?: number;
  rpcUrls?: readonly string[];
};

export { GECKO_FAILURE_BACKOFF_BASE_MS };
/** After a Gecko failure, later requests serve the last list or skip the ticker fallback until this elapses. */
const LIST_FAILURE_COOLDOWN_MS = 60_000;

type CandleSeries = { candles: HourlyClose[]; baseSymbol: string | null; quoteSymbol: string | null; asOf: string; stale?: boolean };
type StoredList = PoolListResult & { fetchedAt: number };

const candleCache = new AsyncCache<CandleSeries>({
  ttlMs: CANDLE_TTL_MS,
  failureTtlMs: FAILURE_TTL_MS,
  ttlFor: (value) => (value.stale ? FAILURE_TTL_MS : CANDLE_TTL_MS),
});
const lastGoodCandles = new Map<string, { atMs: number; value: CandleSeries }>();
const lastGoodPools = new Map<string, ListedPool>();
let memory: { at: number; value: PoolListResult } | null = null;
/** The one in-flight list walk. Persisted cache fills and the prewarm both use it. */
let refreshing: Promise<PoolListResult | null> | null = null;
let failureCooldownUntil = 0;
/** Tickers seen on a previous walk, seeded with the known c-stocks. A new ticker joins after it is read. */
const rememberedTickers = new Set<string>(EXPECTED_C_STOCKS);
let persisted: (() => Promise<StoredList>) | null = null;
let persistedReady: Promise<void> | null = null;

export function clearBaseStockCache(): void {
  memory = null;
  refreshing = null;
  failureCooldownUntil = 0;
  rememberedTickers.clear();
  for (const ticker of EXPECTED_C_STOCKS) rememberedTickers.add(ticker);
  candleCache.clear();
  lastGoodCandles.clear();
  lastGoodPools.clear();
}

function clock(deps: Deps): number {
  return deps.nowMs ?? Date.now();
}

function failureCooldownActive(now: number): boolean {
  return now < failureCooldownUntil;
}

function noteListFailure(now: number): void {
  failureCooldownUntil = Math.max(failureCooldownUntil, now + LIST_FAILURE_COOLDOWN_MS);
}

async function geckoJson(url: string, deps: Deps): Promise<unknown> {
  const gate = deps.gate ?? geckoGate;
  const fetcher = deps.fetcher ?? fetch;
  const result = await geckoGatedJson(fetcher, url, {
    gate,
    timeoutMs: 8_000,
    init: { next: { revalidate: 3600 } } as RequestInit,
  });
  if (result.ok) return result.body;
  if (isGeckoRateLimited(result)) noteListFailure(clock(deps));
  throw new Error(result.reason);
}

function stockTokens(pages: { body: unknown; fallbackDexId?: string }[]): GeckoToken[] {
  const byAddress = new Map<string, GeckoToken>();
  for (const page of pages) {
    for (const token of parseGeckoPoolPage(page.body, page.fallbackDexId).tokens) {
      if (isCoinbaseStock(token)) byAddress.set(token.address.toLowerCase(), token);
    }
  }
  return [...byAddress.values()];
}

async function applySwapFees(pools: ListedPool[], deps: Deps): Promise<ListedPool[]> {
  if (!pools.length) return pools;
  try {
    const fees = await readSwapFees(pools, deps.fetcher ?? fetch, deps.rpcUrls);
    if (!fees.size) return pools;
    return pools.map((pool) => {
      const fee = fees.get(pool.poolId);
      return fee ? { ...pool, feeTier: fee.feeTier, feeTierPct: fee.feeTierPct } : pool;
    });
  } catch {
    return pools;
  }
}

function rememberTicker(symbol: string): void {
  const ticker = canonicalStockSymbol(symbol);
  if (ticker) rememberedTickers.add(ticker);
}

/** Full verified snapshot (min TVL 0). Callers filter `token` and `minTvlUsd` in memory. */
async function loadPoolList(deps: Deps): Promise<PoolListResult> {
  const started = clock(deps);
  const walkDeps: WalkDeps = { ...deps, deadlineAt: deps.deadlineAt ?? started + (deps.walkDeadlineMs ?? WALK_DEADLINE_MS) };
  // During a failure cooldown the page walk still runs, but ticker search does not. Search is what
  // finds the other venue; hammering it after a 429 is how a cold call used to blow the timeout.
  const queries = failureCooldownActive(started) ? [] : [...rememberedTickers].map((ticker) => ticker.toLowerCase());
  const collected = await collectBaseStockBodies(walkDeps, queries);
  let failed = collected.failed;
  if (failed) noteListFailure(clock(deps));
  for (const dexId of collected.cappedDexIds) {
    // eslint-disable-next-line no-console -- the free-tier page cap can hide a c-stock that has not been seen yet
    console.warn(`[base-stock] ${dexId} page ${FREE_TIER_PAGE_CAP} is the free-tier cap and still returned pools, so a c-stock past this page can be missing`);
  }
  const pages = collected.pages;
  const discovered = stockTokens(pages);
  const queried = new Set(queries);
  const extra: string[] = [];
  for (const token of discovered) {
    rememberTicker(token.symbol);
    const query = token.symbol.toLowerCase();
    if (!queried.has(query)) extra.push(query);
  }
  if (extra.length > 0 && !failureCooldownActive(clock(deps))) {
    const more = await fetchSearchBodies(extra, walkDeps);
    if (more.failed) {
      failed = true;
      noteListFailure(clock(deps));
    }
    for (const body of more.bodies) pages.push({ body });
  }
  const listedTokens = stockTokens(pages);
  for (const token of listedTokens) rememberTicker(token.symbol);
  const stillMissing = [...rememberedTickers].filter((ticker) => !listedTokens.some((token) => canonicalStockSymbol(token.symbol) === ticker));
  if (stillMissing.length > 0) {
    // eslint-disable-next-line no-console -- a page-cap miss must be visible; the message is tickers only
    console.warn(`[base-stock] expected tickers missing from the pool list: ${stillMissing.join(", ")}`);
  }
  if (pages.length === 0) {
    noteListFailure(clock(deps));
    throw new Error("Pool data is temporarily unavailable.");
  }
  const chain = await readOnchainSymbols(listedTokens.map((token) => token.address), deps.fetcher ?? fetch, deps.rpcUrls);
  let pools = assembleListedPools({ pages, onchainSymbols: chain.symbols, minTvlUsd: 0 })
    .filter((pool) => QUOTE_ASSETS.has(pool.quote));
  pools = await applySwapFees(pools, deps);
  const withSymbol = pools.filter((pool) => pool.verification.onchainSymbol).length;
  const onchainCheck = !chain.checked ? "unavailable" as const : withSymbol === pools.length ? "matched" as const : "partial" as const;
  const loaded = { network: "base" as const, note: FEE_NOTE, volumeWindow: "24h" as const, minTvlUsd: 0, onchainCheck, pools };
  // A partial read must not replace a richer snapshot already in memory.
  if (failed && memory && memory.value.pools.length > loaded.pools.length) return memory.value;
  const finished = clock(deps);
  remember(loaded, failed ? finished - LIST_FRESH_MS + PARTIAL_RETRY_MS : finished);
  return loaded;
}

function present(loaded: PoolListResult, minTvlUsd: number, token?: string): PoolListResult {
  const ticker = token ? canonicalStockSymbol(token) : null;
  const needle = token?.trim().toLowerCase();
  const pools = loaded.pools.filter((pool) => {
    if (pool.tvlUsd < minTvlUsd) return false;
    if (!token) return true;
    if (ticker && pool.token.toUpperCase() === ticker.toUpperCase()) return true;
    return pool.poolId === needle || pool.tokenAddress === needle;
  });
  return { ...loaded, minTvlUsd, pools };
}

function remember(value: PoolListResult, at = Date.now()): void {
  memory = { at, value };
  for (const pool of value.pools) lastGoodPools.set(pool.poolId, pool);
}

/** Read through a function so a prior null check in the caller does not freeze this as null. */
function cachedList(): PoolListResult | null {
  return memory?.value ?? null;
}

/**
 * One walk at a time. A second caller, including the persisted cache and the prewarm, waits on this promise.
 * The promise is published before the walk runs: an async function does not pause until its first await,
 * which is after the first fetch, so assigning `refreshing` afterwards let a prewarm inside that fetch
 * start a second walk.
 */
function startWalk(deps: Deps): Promise<PoolListResult | null> {
  if (refreshing) return refreshing;
  if (failureCooldownActive(clock(deps))) return Promise.resolve(memory?.value ?? null);
  let resolveWalk: (value: PoolListResult | null) => void = () => {};
  const walk = new Promise<PoolListResult | null>((resolve) => { resolveWalk = resolve; });
  refreshing = walk;
  void (async () => {
    try {
      resolveWalk(await loadPoolList(deps));
    } catch {
      noteListFailure(clock(deps));
      resolveWalk(null);
    } finally {
      if (refreshing === walk) refreshing = null;
    }
  })();
  return walk;
}

/** Fire-and-forget refresh. A rejected walk must not become an unhandled rejection. */
function refreshInBackground(): void {
  void startWalk({}).catch(() => {});
}

function ensurePersisted(): Promise<void> {
  if (persisted) return Promise.resolve();
  if (!persistedReady) {
    persistedReady = import("next/cache").then(({ unstable_cache }) => {
      persisted = unstable_cache(
        async () => {
          const loaded = await startWalk({});
          if (!loaded) throw new Error("Pool data is temporarily unavailable.");
          // Keep a partial walk's short freshness. `Date.now()` here would mark a failed read fresh for 30 min.
          return { ...loaded, fetchedAt: memory?.at ?? Date.now() };
        },
        ["base-stock-pool-list-v2"],
        { revalidate: LIST_REVALIDATE_SECONDS },
      );
    });
  }
  return persistedReady;
}

async function serveRefreshing(minTvlUsd: number, token: string | undefined): Promise<PoolListResult> {
  const loaded = await refreshing;
  if (loaded) return present(loaded, minTvlUsd, token);
  if (memory) return present(memory.value, minTvlUsd, token);
  throw new Error("Pool data is temporarily unavailable.");
}

/** Start a list read without blocking startup. The production build, unit tests, and the hermetic server do not fetch from here. */
export function prewarmBaseStockPools(): void {
  // SOFINANCE_STOCK_MARKET_LIVE=0 is the hermetic server. Its egress guard records every non-local fetch.
  // `register()` must return before the server accepts traffic, so this does not await the walk.
  if (process.env.SOFINANCE_STOCK_MARKET_LIVE === "0" || process.env.NEXT_PHASE === "phase-production-build" || process.env.VITEST) return;
  refreshInBackground();
}

export async function listBaseStockPools(options: { token?: string; minTvlUsd?: number } & Deps = {}): Promise<PoolListResult> {
  const minTvlUsd = options.minTvlUsd ?? DEFAULT_MIN_TVL_USD;
  if (!Number.isFinite(minTvlUsd) || minTvlUsd < 0) throw new Error("minTvlUsd must be zero or greater");
  // Injected transports re-walk so unit tests can observe one read. Production never passes them:
  // every token / minTvlUsd filter is applied to the one cached snapshot below.
  if (options.fetcher || options.gate || options.rpcUrls) {
    return present(await loadPoolList(options), minTvlUsd, options.token);
  }
  const now = clock(options);
  if (memory) {
    if (now - memory.at >= LIST_FRESH_MS && !failureCooldownActive(now)) refreshInBackground();
    return present(memory.value, minTvlUsd, options.token);
  }
  if (refreshing) return serveRefreshing(minTvlUsd, options.token);
  if (failureCooldownActive(now)) throw new Error("Pool data is temporarily unavailable.");
  await ensurePersisted();
  if (refreshing) return serveRefreshing(minTvlUsd, options.token);
  const readPersisted = persisted;
  if (!readPersisted) throw new Error("Pool data is temporarily unavailable.");
  try {
    const stored = await readPersisted();
    const { fetchedAt, ...loaded } = stored;
    remember(loaded, fetchedAt);
    if (clock(options) - fetchedAt >= LIST_FRESH_MS && !failureCooldownActive(clock(options))) refreshInBackground();
    return present(loaded, minTvlUsd, options.token);
  } catch {
    const loaded = await startWalk({});
    if (loaded) return present(loaded, minTvlUsd, options.token);
    const snapshot = cachedList();
    if (snapshot) return present(snapshot, minTvlUsd, options.token);
    throw new Error("Pool data is temporarily unavailable.");
  }
}

function priceUnit(baseSymbol: string | null, quoteSymbol: string | null): string {
  if (baseSymbol && quoteSymbol) return `${quoteSymbol} per 1 ${baseSymbol}`;
  return "quote token per 1 base token";
}

async function loadCandles(poolId: string, deps: Deps): Promise<CandleSeries> {
  const body = await geckoJson(geckoOhlcvUrl("base", poolId, "hour", { limit: HOURLY_LIMIT, currency: "token" }), deps);
  const parsed = parseGeckoHourlyCandles(body);
  const meta = body && typeof body === "object" && !Array.isArray(body) ? (body as { meta?: { base?: { symbol?: unknown }; quote?: { symbol?: unknown } } }).meta : undefined;
  return {
    candles: parsed.candles,
    baseSymbol: typeof meta?.base?.symbol === "string" ? meta.base.symbol : null,
    quoteSymbol: typeof meta?.quote?.symbol === "string" ? meta.quote.symbol : null,
    asOf: new Date().toISOString(),
  };
}

function staleCandles(poolId: string): CandleSeries | null {
  const last = lastGoodCandles.get(poolId);
  if (!last || Date.now() - last.atMs > CANDLE_STALE_MAX_MS) return null;
  return { ...last.value, stale: true };
}

async function loadCandlesResilient(poolId: string, deps: Deps): Promise<CandleSeries | null> {
  try {
    const series = await candleCache.get(poolId, () => loadCandles(poolId, deps));
    if (series.candles.length > 0) {
      const atMs = Date.parse(series.asOf);
      lastGoodCandles.set(poolId, { atMs: Number.isFinite(atMs) ? atMs : Date.now(), value: series });
    }
    return series;
  } catch {
    return staleCandles(poolId);
  }
}

function poolFromDetail(body: unknown): ListedPool | null {
  const pools = assembleListedPools({ pages: [{ body }], onchainSymbols: new Map(), minTvlUsd: 0 });
  return pools[0] ?? null;
}

function cachedListedPool(poolId: string): ListedPool | null {
  const fromMemory = memory?.value.pools.find((pool) => pool.poolId === poolId);
  return fromMemory ?? lastGoodPools.get(poolId) ?? null;
}

type ResolvedPool = { pool: ListedPool; unverified: false } | { pool: null; unverified: boolean };

async function resolveListedPool(poolId: string, deps: Deps): Promise<ResolvedPool> {
  const cached = cachedListedPool(poolId);
  if (cached) return { pool: cached, unverified: false };
  try {
    const listed = await listBaseStockPools({
      minTvlUsd: 0, fetcher: deps.fetcher, gate: deps.gate, rpcUrls: deps.rpcUrls, sleep: deps.sleep, nowMs: deps.nowMs,
    });
    const fromList = listed.pools.find((pool) => pool.poolId === poolId);
    if (fromList) {
      lastGoodPools.set(poolId, fromList);
      return { pool: fromList, unverified: false };
    }
  } catch {
    const fallback = cachedListedPool(poolId);
    if (fallback) return { pool: fallback, unverified: false };
  }
  try {
    const detail = await geckoJson(geckoPoolUrl("base", poolId), deps);
    const pool = poolFromDetail(detail);
    if (pool && venueForDex(pool.dexId)) {
      lastGoodPools.set(poolId, pool);
      return { pool, unverified: false };
    }
    return { pool: null, unverified: true };
  } catch {
    const fallback = cachedListedPool(poolId);
    return fallback ? { pool: fallback, unverified: false } : { pool: null, unverified: false };
  }
}

function unavailableSuggestion(input: {
  poolId: string;
  window: HistoryWindow;
  pool: ListedPool | null;
  feeTier: string | null;
  reason: string;
}): RangeSuggestion & { poolId: string; token: string | null; venue: ListedPool["venue"] | null; feeTier: string | null } {
  return {
    status: "unavailable",
    reason: input.reason,
    window: input.window,
    note: FEE_NOTE,
    priceUnit: "quote token per 1 base token",
    center: null,
    currentPrice: null,
    presets: [],
    custom: null,
    session: {
      hoursInWindow: 0, includedHours: 0, offHours: 0, staleNavHours: 0,
      offHoursNote: OFF_HOURS_NOTE,
      staleNavNote: STALE_NAV_NOTE,
    },
    poolId: input.poolId,
    token: input.pool?.token ?? null,
    venue: input.pool?.venue ?? null,
    feeTier: input.feeTier,
    stale: true,
    degraded: input.reason,
    as_of: null,
  };
}

type SuggestPoolInput = {
  poolId: string;
  window?: HistoryWindow;
  priceMin?: number;
  priceMax?: number;
} & Deps;

export async function suggestRangeForPool(input: SuggestPoolInput): Promise<RangeSuggestion & {
  poolId: string;
  token: string | null;
  venue: ListedPool["venue"] | null;
  feeTier: string | null;
}> {
  let poolId = input.poolId.trim();
  const deps: Deps = input;
  if (!POOL_ID.test(poolId)) {
    const listed = await listBaseStockPools({ token: poolId, minTvlUsd: 0, fetcher: deps.fetcher, gate: deps.gate, rpcUrls: deps.rpcUrls });
    const best = listed.pools.slice().sort((left, right) => right.tvlUsd - left.tvlUsd)[0];
    if (!best) throw new Error("That pool is not a verified Coinbase tokenized-stock pool on Aerodrome Slipstream or Uniswap v4.");
    poolId = best.poolId;
  } else {
    poolId = poolId.toLowerCase();
  }
  const window = input.window ?? "7d";
  const custom = input.priceMin !== undefined || input.priceMax !== undefined
    ? { priceMin: input.priceMin ?? Number.NaN, priceMax: input.priceMax ?? Number.NaN }
    : null;
  if (custom && (!(custom.priceMin > 0) || !(custom.priceMax > custom.priceMin))) {
    throw new Error("priceMin and priceMax must both be set, and priceMax must be above priceMin");
  }
  const resolved = await resolveListedPool(poolId, deps);
  if (!resolved.pool) {
    if (resolved.unverified) {
      throw new Error("That pool is not a verified Coinbase tokenized-stock pool on Aerodrome Slipstream or Uniswap v4.");
    }
    return unavailableSuggestion({ poolId, window, pool: null, feeTier: null, reason: UNAVAILABLE });
  }
  const pool = resolved.pool;
  const chain = await readOnchainSymbols([pool.tokenAddress], deps.fetcher ?? fetch, deps.rpcUrls);
  const onchain = chain.symbols.get(pool.tokenAddress);
  const chainTicker = onchain ? canonicalStockSymbol(onchain) : null;
  if (chain.checked && onchain && chainTicker !== pool.token) {
    throw new Error("The on-chain token symbol does not match the indexer.");
  }
  const priced = (await applySwapFees([pool], deps))[0] ?? pool;
  const series = await loadCandlesResilient(poolId, deps);
  if (!series || series.candles.length === 0) {
    return unavailableSuggestion({
      poolId: pool.poolId, window, pool, feeTier: priced.feeTier, reason: UNAVAILABLE,
    });
  }
  const suggestion = suggestFromCloses({
    candles: series.candles,
    window,
    nowSeconds: input.nowSeconds ?? Math.floor(Date.now() / 1000),
    priceUnit: priceUnit(series.baseSymbol, series.quoteSymbol),
    custom,
  });
  const staleReason = series.stale ? staleCandleReason(series.asOf) : null;
  return {
    ...suggestion,
    poolId: pool.poolId,
    token: pool.token,
    venue: pool.venue,
    feeTier: priced.feeTier,
    session: suggestion.session,
    as_of: series.asOf,
    ...(staleReason ? { stale: true, degraded: staleReason, reason: staleReason } : {}),
  };
}
