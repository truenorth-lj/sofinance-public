import "@/lib/engine-host";
import "server-only";

import { AsyncCache } from "@/lib/async-cache";
import { geckoGate, geckoOhlcvUrl, geckoPoolUrl } from "@/lib/pool-metrics/gecko";
import { parseGeckoHourlyCandles } from "@/lib/range-apr/gecko-candles";
import { ThrottleGate } from "@/lib/range-apr/throttle-gate";
import { fetchJsonOnce } from "@/lib/range-apr/upstream-http";
import { FEE_NOTE } from "./copy";
import { readOnchainSymbols } from "./erc20-symbol";
import {
  collectBaseStockBodies, fetchSearchBodies, FREE_TIER_PAGE_CAP, GECKO_FAILURE_BACKOFF_BASE_MS, GECKO_FAILURE_BACKOFF_CAP_MS,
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
const DEFAULT_MIN_TVL_USD = 1_000;
const POOL_ID = /^0x(?:[0-9a-fA-F]{40}|[0-9a-fA-F]{64})$/;

type Deps = WalkDeps & {
  gate?: ThrottleGate;
  nowSeconds?: number;
  rpcUrls?: readonly string[];
};

/** Candle and pool-detail reads. The pool list does not use this spacing; see `gecko-walk.ts`. */
export const BASE_STOCK_GECKO_SPACING_MS = 6_000;
export { GECKO_FAILURE_BACKOFF_BASE_MS };
/** After a Gecko failure, later requests serve the last list or skip the ticker fallback until this elapses. */
const LIST_FAILURE_COOLDOWN_MS = 60_000;

type CandleSeries = { candles: HourlyClose[]; baseSymbol: string | null; quoteSymbol: string | null };
type StoredList = PoolListResult & { fetchedAt: number };

const candleCache = new AsyncCache<CandleSeries>({ ttlMs: CANDLE_TTL_MS, failureTtlMs: FAILURE_TTL_MS });
/**
 * Candle and pool-detail reads do not use the shared GeckoTerminal gate. A 429 here cools only this
 * gate, so one pool read cannot pause Solana range APR. The pool list walk does not use this gate.
 */
export function createBaseStockGeckoGate(options: { now?: () => number; sleep?: (ms: number) => Promise<void> } = {}): ThrottleGate {
  return new ThrottleGate({ minSpacingMs: BASE_STOCK_GECKO_SPACING_MS, defaultCooldownMs: 20_000, ...options });
}

const baseStockGeckoGate = createBaseStockGeckoGate();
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

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function geckoJson(url: string, deps: Deps): Promise<unknown> {
  const gate = deps.gate ?? baseStockGeckoGate;
  const fetcher = deps.fetcher ?? fetch;
  const sleep = deps.sleep ?? wait;
  const yieldToShared = gate === baseStockGeckoGate;
  let last = "Pool data is temporarily unavailable.";
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      const run = await gate.run(async () => {
        if (yieldToShared) {
          const busy = Math.max(geckoGate.blockedForMs(), geckoGate.nextStartInMs());
          if (busy > 0) await sleep(busy);
        }
        const result = await fetchJsonOnce(fetcher, url, 8_000, { next: { revalidate: 3600 } } as RequestInit);
        if (!result.ok && result.status === 429) gate.block(result.retryAfterMs);
        if (!result.ok) throw new Error(result.reason);
        return result.body;
      });
      if ("blocked" in run) {
        await sleep(run.blocked);
        continue;
      }
      return run.value;
    } catch (error) {
      last = error instanceof Error && error.message ? error.message : last;
      if (attempt === 4) {
        noteListFailure(clock(deps));
        break;
      }
      const backoff = Math.min(GECKO_FAILURE_BACKOFF_CAP_MS, GECKO_FAILURE_BACKOFF_BASE_MS * 2 ** attempt);
      gate.block(backoff);
      await sleep(Math.max(gate.blockedForMs(), backoff));
    }
  }
  throw new Error(last);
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
  };
}

function poolFromDetail(body: unknown): ListedPool | null {
  const pools = assembleListedPools({ pages: [{ body }], onchainSymbols: new Map(), minTvlUsd: 0 });
  return pools[0] ?? null;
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
  const detail = await geckoJson(geckoPoolUrl("base", poolId), deps);
  const pool = poolFromDetail(detail);
  if (!pool || !venueForDex(pool.dexId)) throw new Error("That pool is not a verified Coinbase tokenized-stock pool on Aerodrome Slipstream or Uniswap v4.");
  const chain = await readOnchainSymbols([pool.tokenAddress], deps.fetcher ?? fetch, deps.rpcUrls);
  const onchain = chain.symbols.get(pool.tokenAddress);
  const chainTicker = onchain ? canonicalStockSymbol(onchain) : null;
  if (chain.checked && onchain && chainTicker !== pool.token) {
    throw new Error("The on-chain token symbol does not match the indexer.");
  }
  const priced = (await applySwapFees([pool], deps))[0] ?? pool;
  const series = deps.fetcher
    ? await loadCandles(poolId, deps)
    : await candleCache.get(poolId, () => loadCandles(poolId, deps));
  const suggestion = suggestFromCloses({
    candles: series.candles,
    window,
    nowSeconds: input.nowSeconds ?? Math.floor(Date.now() / 1000),
    priceUnit: priceUnit(series.baseSymbol, series.quoteSymbol),
    custom,
  });
  return {
    ...suggestion,
    poolId: pool.poolId,
    token: pool.token,
    venue: pool.venue,
    feeTier: priced.feeTier,
    session: suggestion.session,
  };
}
