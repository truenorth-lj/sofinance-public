import "@/lib/engine-host";
import "server-only";

import { AsyncCache } from "@/lib/async-cache";
import {
  geckoDexPoolsUrl, geckoGate, geckoOhlcvUrl, geckoPoolUrl, geckoSearchPoolsUrl,
} from "@/lib/pool-metrics/gecko";
import { parseGeckoHourlyCandles } from "@/lib/range-apr/gecko-candles";
import type { ThrottleGate } from "@/lib/range-apr/throttle-gate";
import { fetchJsonOnce } from "@/lib/range-apr/upstream-http";
import { FEE_NOTE } from "./copy";
import { readOnchainSymbols } from "./erc20-symbol";
import type { HistoryWindow, HourlyClose } from "./historical-coverage";
import { assembleListedPools, formatFeeTier, isCoinbaseStock, parseGeckoPoolPage, type GeckoToken } from "./parse";
import { suggestFromCloses } from "./suggest-range";
import type { ListedPool, PoolListResult, RangeSuggestion } from "./types";
import { DEX_SCAN, QUOTE_ASSETS, venueForDex } from "./venues";

const HOURLY_LIMIT = 1000;
const LIST_TTL_MS = 5 * 60_000;
const CANDLE_TTL_MS = 30 * 60_000;
const FAILURE_TTL_MS = 15_000;
const FEE_DETAIL_CAP = 40;
export const DEFAULT_MIN_TVL_USD = 1_000;

type Deps = {
  fetcher?: typeof fetch;
  gate?: ThrottleGate;
  nowSeconds?: number;
  rpcUrls?: readonly string[];
};

type CandleSeries = { candles: HourlyClose[]; baseSymbol: string | null; quoteSymbol: string | null };

const listCache = new AsyncCache<PoolListResult>({ ttlMs: LIST_TTL_MS, failureTtlMs: FAILURE_TTL_MS });
const candleCache = new AsyncCache<CandleSeries>({ ttlMs: CANDLE_TTL_MS, failureTtlMs: FAILURE_TTL_MS });

export function clearBaseStockCache(): void {
  listCache.clear();
  candleCache.clear();
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function geckoJson(url: string, deps: Deps): Promise<unknown> {
  const gate = deps.gate ?? geckoGate;
  const fetcher = deps.fetcher ?? fetch;
  let last = "Pool data is temporarily unavailable.";
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      const run = await gate.run(async () => {
        const result = await fetchJsonOnce(fetcher, url, 8_000, { next: { revalidate: 300 } } as RequestInit);
        if (!result.ok && result.status === 429) gate.block(result.retryAfterMs);
        if (!result.ok) throw new Error(result.reason);
        return result.body;
      });
      if ("blocked" in run) {
        await wait(run.blocked);
        continue;
      }
      return run.value;
    } catch (error) {
      last = error instanceof Error && error.message ? error.message : last;
      const pause = gate.blockedForMs();
      if (attempt === 4 || pause === 0) break;
      await wait(pause);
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

async function fillMissingFees(pools: ListedPool[], deps: Deps): Promise<ListedPool[]> {
  const pending = pools.filter((pool) => pool.feeTierPct === null).sort((left, right) => right.tvlUsd - left.tvlUsd).slice(0, FEE_DETAIL_CAP);
  if (!pending.length) return pools;
  const filled = new Map<string, { feePct: number; feeTier: string }>();
  for (const pool of pending) {
    try {
      const body = await geckoJson(geckoPoolUrl("base", pool.poolId), deps);
      const parsed = parseGeckoPoolPage(body).pools[0];
      if (parsed?.feePct !== null && parsed?.feePct !== undefined) filled.set(pool.poolId, { feePct: parsed.feePct, feeTier: formatFeeTier(parsed.feePct) });
    } catch {
      // A missing fee tier stays null. The pool itself is still listed.
    }
  }
  if (!filled.size) return pools;
  return pools.map((pool) => {
    const fee = filled.get(pool.poolId);
    return fee ? { ...pool, feeTier: fee.feeTier, feeTierPct: fee.feePct } : pool;
  });
}

async function loadPoolList(minTvlUsd: number, deps: Deps): Promise<PoolListResult> {
  const pages: { body: unknown; fallbackDexId?: string }[] = [];
  for (const scan of DEX_SCAN) {
    for (let page = 1; page <= scan.pages; page += 1) {
      pages.push({ body: await geckoJson(geckoDexPoolsUrl("base", scan.dexId, page), deps), fallbackDexId: scan.dexId });
    }
  }
  const discovered = stockTokens(pages);
  for (const token of discovered) {
    try {
      // Dex pages already include Aerodrome pools. Search adds the other venue for this ticker.
      pages.push({ body: await geckoJson(geckoSearchPoolsUrl("base", token.symbol), deps) });
    } catch {
      // Keep the pools already read. This token's other venue is absent until the next read.
    }
  }
  const chain = await readOnchainSymbols(discovered.map((token) => token.address), deps.fetcher ?? fetch, deps.rpcUrls);
  let pools = assembleListedPools({ pages, onchainSymbols: chain.symbols, minTvlUsd })
    .filter((pool) => QUOTE_ASSETS.has(pool.quote));
  pools = await fillMissingFees(pools, deps);
  const withSymbol = pools.filter((pool) => pool.verification.onchainSymbol).length;
  const onchainCheck = !chain.checked ? "unavailable" : withSymbol === pools.length ? "matched" : "partial";
  return { network: "base", note: FEE_NOTE, volumeWindow: "24h", minTvlUsd, onchainCheck, pools };
}

export async function listBaseStockPools(options: { token?: string; minTvlUsd?: number } & Deps = {}): Promise<PoolListResult> {
  const minTvlUsd = options.minTvlUsd ?? DEFAULT_MIN_TVL_USD;
  if (!Number.isFinite(minTvlUsd) || minTvlUsd < 0) throw new Error("minTvlUsd must be zero or greater");
  const deps: Deps = options;
  const loaded = options.fetcher || options.gate || options.rpcUrls
    ? await loadPoolList(minTvlUsd, deps)
    : await listCache.get(`list:${minTvlUsd}`, () => loadPoolList(minTvlUsd, deps));
  const token = options.token?.trim();
  if (!token) return loaded;
  const wanted = token.toUpperCase();
  return { ...loaded, pools: loaded.pools.filter((pool) => pool.token.toUpperCase() === wanted || pool.tokenAddress === token.toLowerCase()) };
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
  const poolId = input.poolId.trim().toLowerCase();
  const deps: Deps = input;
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
  if (chain.checked && onchain && onchain !== pool.token) {
    throw new Error("The on-chain token symbol does not match the indexer.");
  }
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
    feeTier: pool.feeTier,
    session: suggestion.session,
  };
}
