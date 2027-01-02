import "server-only";

import { BASE_POOLS, type BasePool } from "@sofinance/engine/protocols/base-cl";
import { poolFeeAprPct } from "@sofinance/engine/fee-apr";
import { geckoGate } from "@/lib/pool-metrics/gecko";
import { parseRetryAfterMs } from "@/lib/range-apr/upstream-http";
import type { ThrottleGate } from "@/lib/range-apr/throttle-gate";
import { captureGeckoRateLimitWarning } from "@/lib/sentry/capture";

/** GeckoTerminal answered 429, or the cron gate is still blocked from one. Page reads turn this into "no market". */
export class BaseMarketThrottled extends Error {
  constructor() {
    super("GeckoTerminal throttled");
    this.name = "BaseMarketThrottled";
  }
}

export type LiveBaseMarket = {
  poolId: string;
  tvlUsd: number;
  volume24hUsd: number;
  price0Usd: number | null;
  price1Usd: number | null;
  /** When this successful fetch was stored. A later failure does not move it. */
  fetchedAt: string;
};

/** How long one successful nine-pool GeckoTerminal multi response is reused. */
export const BASE_MARKET_CACHE_MS = 30 * 60_000;
let cache: { at: number; rows: Map<string, LiveBaseMarket> } | null = null;
let coolingUntil = 0;

/** Test-only: drop the cached fetch so a later call cannot look fresh. */
export function resetLiveBaseMarketsForTests(): void {
  cache = null;
  coolingUntil = 0;
}

/**
 * One GeckoTerminal GET on the shared gate (or the cron gate when the refresh passes one).
 * A 429 blocks that gate and throws {@link BaseMarketThrottled}.
 */
export async function gatedGeckoFetch(url: string, fetcher: typeof fetch, gate?: ThrottleGate): Promise<Response> {
  const used = gate ?? geckoGate;
  const exec = () => fetcher(url, { headers: { accept: "application/json" } });
  const result = await used.run(exec);
  if ("blocked" in result) throw new BaseMarketThrottled();
  if (result.value.status === 429) {
    used.block(parseRetryAfterMs(result.value.headers?.get?.("retry-after") ?? null, Date.now()) ?? undefined);
    captureGeckoRateLimitWarning({ reason: "Upstream request failed (429)" });
    throw new BaseMarketThrottled();
  }
  return result.value;
}

/** Live GeckoTerminal figures for the nine pools, one multi call, cached for 30 minutes. Null when the fetch fails. */
export async function readLiveBaseMarkets(now = Date.now(), fetcher: typeof fetch = fetch, gate?: ThrottleGate): Promise<Map<string, LiveBaseMarket> | null> {
  if (cache && now - cache.at < BASE_MARKET_CACHE_MS) return cache.rows;
  if (now < coolingUntil) return gate?.hit429 ? Promise.reject(new BaseMarketThrottled()) : null;
  try {
    const ids = BASE_POOLS.map((pool) => pool.poolId).join(",");
    const response = await gatedGeckoFetch(`https://api.geckoterminal.com/api/v2/networks/base/pools/multi/${ids}`, fetcher, gate);
    if (response.status === 429) {
      coolingUntil = now + 60_000;
      throw new BaseMarketThrottled();
    }
    if (!response.ok) return null;
    const rows = parseMarkets(await response.json(), BASE_POOLS, new Date(now).toISOString());
    if (!rows.size) return null;
    cache = { at: now, rows };
    return rows;
  } catch (error) {
    if (error instanceof BaseMarketThrottled) {
      coolingUntil = Math.max(coolingUntil, now + 60_000);
      if (gate) throw error;
    }
    return null;
  }
}

export function liveFeeApr(pool: BasePool, market: LiveBaseMarket, feeBps = pool.listedFeeBps, lpFeeFraction = 1): number | null {
  return poolFeeAprPct({
    feeRate: (feeBps / 10_000) * lpFeeFraction,
    dailyVolumeUsd: market.volume24hUsd,
    tvlUsd: market.tvlUsd,
  });
}

function parseMarkets(body: unknown, pools: readonly BasePool[], fetchedAt: string): Map<string, LiveBaseMarket> {
  const rows = new Map<string, LiveBaseMarket>();
  const list = body && typeof body === "object" && Array.isArray((body as { data?: unknown }).data)
    ? (body as { data: unknown[] }).data
    : [];
  for (const pool of pools) {
    const item = list.find((entry) => isPool(entry, pool.poolId));
    if (!item || typeof item !== "object") continue;
    const attributes = (item as { attributes?: unknown }).attributes;
    const relationships = (item as { relationships?: unknown }).relationships;
    if (!attributes || typeof attributes !== "object") continue;
    const tvl = number((attributes as { reserve_in_usd?: unknown }).reserve_in_usd);
    const volume = attributes && typeof (attributes as { volume_usd?: unknown }).volume_usd === "object"
      ? number(((attributes as { volume_usd: { h24?: unknown } }).volume_usd).h24)
      : null;
    if (tvl === null || volume === null) continue;
    const prices = tokenPrices(pool, attributes as { base_token_price_usd?: unknown; quote_token_price_usd?: unknown }, relationships);
    rows.set(pool.poolId, { poolId: pool.poolId, tvlUsd: tvl, volume24hUsd: volume, ...prices, fetchedAt });
  }
  return rows;
}

function isPool(entry: unknown, poolId: string): boolean {
  if (!entry || typeof entry !== "object") return false;
  const id = (entry as { id?: unknown }).id;
  const address = (entry as { attributes?: { address?: unknown } }).attributes?.address;
  const needle = poolId.toLowerCase();
  return (typeof id === "string" && id.toLowerCase().endsWith(needle))
    || (typeof address === "string" && address.toLowerCase() === needle);
}

function tokenPrices(
  pool: BasePool,
  attributes: { base_token_price_usd?: unknown; quote_token_price_usd?: unknown },
  relationships: unknown,
): { price0Usd: number | null; price1Usd: number | null } {
  const base = number(attributes.base_token_price_usd);
  const quote = number(attributes.quote_token_price_usd);
  if (base === null || quote === null) return { price0Usd: null, price1Usd: null };
  const baseAddress = relAddress(relationships, "base_token");
  if (!baseAddress) return { price0Usd: null, price1Usd: null };
  const baseIs0 = baseAddress === pool.token0.address.toLowerCase();
  return baseIs0 ? { price0Usd: base, price1Usd: quote } : { price0Usd: quote, price1Usd: base };
}

function relAddress(relationships: unknown, name: string): string | null {
  if (!relationships || typeof relationships !== "object") return null;
  const rel = (relationships as Record<string, unknown>)[name];
  if (!rel || typeof rel !== "object") return null;
  const id = (rel as { data?: { id?: unknown } }).data?.id;
  if (typeof id !== "string") return null;
  const address = id.slice(id.indexOf("_") + 1);
  return address.startsWith("0x") ? address.toLowerCase() : null;
}

function number(value: unknown): number | null {
  const parsed = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : Number.NaN;
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}
