import "@/lib/engine-host";
import "server-only";

import { AsyncCache } from "@/lib/async-cache";
import {
  geckoDexPoolsUrl, geckoGate, geckoOhlcvUrl, geckoPoolUrl, geckoSearchPoolsUrl,
} from "@/lib/pool-metrics/gecko";
import { parseGeckoHourlyCandles } from "@/lib/range-apr/gecko-candles";
import { ThrottleGate } from "@/lib/range-apr/throttle-gate";
import { fetchJsonOnce } from "@/lib/range-apr/upstream-http";
import { FEE_NOTE } from "./copy";
import { readOnchainSymbols } from "./erc20-symbol";
import type { HistoryWindow, HourlyClose } from "./historical-coverage";
import { assembleListedPools, isCoinbaseStock, parseGeckoPoolPage, type GeckoToken } from "./parse";
import { readSwapFees } from "./swap-fee";
import { suggestFromCloses } from "./suggest-range";
import type { ListedPool, PoolListResult, RangeSuggestion } from "./types";
import { canonicalStockSymbol, DEX_SCAN, EXPECTED_C_STOCKS, QUOTE_ASSETS, venueForDex } from "./venues";

const HOURLY_LIMIT = 1000;
/** A fresh list is served as-is. After this, the last list is served while a refresh runs. */
const LIST_FRESH_MS = 30 * 60_000;
/** Drop a list only after this age, and only when a refresh has not replaced it. */
const LIST_STALE_MS = 6 * 60 * 60_000;
const LIST_REVALIDATE_SECONDS = 6 * 60 * 60;
const CANDLE_TTL_MS = 30 * 60_000;
const FAILURE_TTL_MS = 15_000;
export const DEFAULT_MIN_TVL_USD = 1_000;
const POOL_ID = /^0x(?:[0-9a-fA-F]{40}|[0-9a-fA-F]{64})$/;

type Deps = {
  fetcher?: typeof fetch;
  gate?: ThrottleGate;
  nowSeconds?: number;
  rpcUrls?: readonly string[];
  sleep?: (ms: number) => Promise<void>;
};

/** 10 calls/min. GeckoTerminal's keyless quota is about 30/min per IP, shared with Solana range APR. */
export const BASE_STOCK_GECKO_SPACING_MS = 6_000;
export const GECKO_FAILURE_BACKOFF_BASE_MS = 1_000;
const GECKO_FAILURE_BACKOFF_CAP_MS = 20_000;

type CandleSeries = { candles: HourlyClose[]; baseSymbol: string | null; quoteSymbol: string | null };
type StoredList = PoolListResult & { fetchedAt: number };

const candleCache = new AsyncCache<CandleSeries>({ ttlMs: CANDLE_TTL_MS, failureTtlMs: FAILURE_TTL_MS });
/**
 * Base stock pages do not use the shared GeckoTerminal gate. A 429 here cools only this gate,
 * so a pool-list walk cannot pause Solana range APR. Calls still wait when that shared gate is busy.
 * Spacing stays at 10/min so the walk leaves room in the shared ~30/min IP quota.
 */
export function createBaseStockGeckoGate(options: { now?: () => number; sleep?: (ms: number) => Promise<void> } = {}): ThrottleGate {
  return new ThrottleGate({ minSpacingMs: BASE_STOCK_GECKO_SPACING_MS, defaultCooldownMs: 20_000, ...options });
}

const baseStockGeckoGate = createBaseStockGeckoGate();
let memory: { at: number; value: PoolListResult } | null = null;
let refreshing: Promise<void> | null = null;
let persisted: (() => Promise<StoredList>) | null = null;

export function clearBaseStockCache(): void {
  memory = null;
  refreshing = null;
  candleCache.clear();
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
      if (attempt === 4) break;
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

async function loadPoolList(minTvlUsd: number, deps: Deps): Promise<PoolListResult> {
  const pages: { body: unknown; fallbackDexId?: string }[] = [];
  for (const scan of DEX_SCAN) {
    for (let page = 1; page <= scan.pages; page += 1) {
      pages.push({ body: await geckoJson(geckoDexPoolsUrl("base", scan.dexId, page), deps), fallbackDexId: scan.dexId });
    }
  }
  const discovered = stockTokens(pages);
  const seen = new Set(discovered.map((token) => canonicalStockSymbol(token.symbol)).filter((ticker): ticker is string => ticker !== null));
  for (const token of discovered) {
    try {
      // Dex pages already include Aerodrome pools. Search adds the other venue for this ticker.
      pages.push({ body: await geckoJson(geckoSearchPoolsUrl("base", token.symbol.toLowerCase()), deps) });
    } catch {
      // Keep the pools already read. This token's other venue is absent until the next read.
    }
  }
  const missing = EXPECTED_C_STOCKS.filter((ticker) => !seen.has(ticker));
  for (const ticker of missing) {
    try {
      pages.push({ body: await geckoJson(geckoSearchPoolsUrl("base", ticker.toLowerCase()), deps) });
    } catch {
      // The warning below covers a ticker that the search could not add.
    }
  }
  const listedTokens = stockTokens(pages);
  const stillMissing = EXPECTED_C_STOCKS.filter((ticker) => !listedTokens.some((token) => canonicalStockSymbol(token.symbol) === ticker));
  if (stillMissing.length > 0) {
    // eslint-disable-next-line no-console -- a page-cap miss must be visible; the message is tickers only
    console.warn(`[base-stock] expected tickers missing from the pool list: ${stillMissing.join(", ")}`);
  }
  const chain = await readOnchainSymbols(listedTokens.map((token) => token.address), deps.fetcher ?? fetch, deps.rpcUrls);
  let pools = assembleListedPools({ pages, onchainSymbols: chain.symbols, minTvlUsd })
    .filter((pool) => QUOTE_ASSETS.has(pool.quote));
  pools = await applySwapFees(pools, deps);
  const withSymbol = pools.filter((pool) => pool.verification.onchainSymbol).length;
  const onchainCheck = !chain.checked ? "unavailable" : withSymbol === pools.length ? "matched" : "partial";
  return { network: "base", note: FEE_NOTE, volumeWindow: "24h", minTvlUsd, onchainCheck, pools };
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

async function refreshPoolList(): Promise<void> {
  if (refreshing) return refreshing;
  refreshing = (async () => {
    try {
      remember(await loadPoolList(0, {}));
    } catch {
      // Keep the last good list. The next request can try again.
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

async function persistedPoolList(): Promise<StoredList> {
  if (!persisted) {
    const { unstable_cache } = await import("next/cache");
    persisted = unstable_cache(
      async () => {
        const loaded = await loadPoolList(0, {});
        return { ...loaded, fetchedAt: Date.now() };
      },
      ["base-stock-pool-list-v2"],
      { revalidate: LIST_REVALIDATE_SECONDS },
    );
  }
  return persisted();
}

/** Start a list read without blocking startup. The production build, unit tests, and the hermetic server do not fetch from here. */
export function prewarmBaseStockPools(): void {
  // SOFINANCE_STOCK_MARKET_LIVE=0 is the hermetic server. Its egress guard records every non-local fetch.
  if (process.env.SOFINANCE_STOCK_MARKET_LIVE === "0" || process.env.NEXT_PHASE === "phase-production-build" || process.env.VITEST) return;
  void refreshPoolList();
}

export async function listBaseStockPools(options: { token?: string; minTvlUsd?: number } & Deps = {}): Promise<PoolListResult> {
  const minTvlUsd = options.minTvlUsd ?? DEFAULT_MIN_TVL_USD;
  if (!Number.isFinite(minTvlUsd) || minTvlUsd < 0) throw new Error("minTvlUsd must be zero or greater");
  if (options.fetcher || options.gate || options.rpcUrls) {
    return present(await loadPoolList(minTvlUsd, options), minTvlUsd, options.token);
  }
  const now = Date.now();
  if (memory && now - memory.at < LIST_FRESH_MS) return present(memory.value, minTvlUsd, options.token);
  if (memory && now - memory.at < LIST_STALE_MS) {
    void refreshPoolList();
    return present(memory.value, minTvlUsd, options.token);
  }
  if (refreshing) {
    await refreshing;
    if (memory) return present(memory.value, minTvlUsd, options.token);
  }
  try {
    const stored = await persistedPoolList();
    const { fetchedAt, ...loaded } = stored;
    remember(loaded, fetchedAt);
    if (Date.now() - fetchedAt >= LIST_FRESH_MS) void refreshPoolList();
    return present(loaded, minTvlUsd, options.token);
  } catch {
    await refreshPoolList();
    if (!memory) throw new Error("Pool data is temporarily unavailable.");
    return present(memory.value, minTvlUsd, options.token);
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

export type SuggestPoolInput = {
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
