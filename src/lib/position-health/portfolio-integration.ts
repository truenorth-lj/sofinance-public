/**
 * Portfolio page integration for position health checks.
 * Fetches pool metrics from /api/rwa-pairs and assesses position health.
 */

import type { UnifiedPosition } from "@/lib/unified-positions/model";
import { assessUnifiedPosition, getMostCriticalFinding } from "./integration";
import type { HealthFinding } from "./assess";
import { rangeGridFromPosition } from "./range-grid";
import type { RwaPairRow } from "@/lib/rwa-pairs";
import type { RangeSuggestionData } from "./suggest-range";

/**
 * Pool metrics cache from /api/rwa-pairs response.
 */
export type PoolMetricsCache = Map<string, PoolMetricsEntry>;

export type PoolMetricsEntry = {
  tvlUsd: number | null;
  fees24hUsd: number | null;
  feeTierBps: number | null;
  symbolA: string;
  symbolB: string;
  multiplierA?: number;
  multiplierB?: number;
  /** Listed token-B-per-token-A price, when the pair feed has one. */
  priceBPerA?: number | null;
  /** Grid step from the pair (Meteora bin step) when the position itself has none. */
  tickSpacing?: number;
  /** Alternative pools for the same pair (higher fee activity). */
  alternatives: Array<{
    poolId: string;
    protocol: string;
    tvlUsd: number | null;
    fees24hUsd: number | null;
    feeTierBps: number | null;
  }>;
};

/**
 * Build a pool metrics cache from /api/rwa-pairs response.
 */
export function buildPoolMetricsCache(pairs: RwaPairRow[]): PoolMetricsCache {
  const cache = new Map<string, PoolMetricsEntry>();

  if (!Array.isArray(pairs)) return cache;

  // Group pairs by token pair (symbolA + symbolB) to find alternatives
  const pairGroups = new Map<string, RwaPairRow[]>();
  for (const pair of pairs) {
    // Skip invalid entries. poolAddress alone identifies the pool; protocol may be absent.
    if (!pair || typeof pair.poolAddress !== "string" || pair.poolAddress.length === 0 || !pair.symbolA || !pair.symbolB) continue;
    
    const pairKey = [pair.symbolA, pair.symbolB].sort().join("/");
    const group = pairGroups.get(pairKey) ?? [];
    group.push(pair);
    pairGroups.set(pairKey, group);
  }

  // Build cache entries
  for (const pair of pairs) {
    // Skip invalid entries. poolAddress is required; a missing protocol degrades to an address-only key.
    if (!pair || typeof pair.poolAddress !== "string" || pair.poolAddress.length === 0 || !pair.symbolA || !pair.symbolB) continue;
    
    const pairKey = [pair.symbolA, pair.symbolB].sort().join("/");
    const alternativesGroup = pairGroups.get(pairKey) ?? [];

    // Pool address alone is unique, so a pair with no protocol still lands in the cache.
    cache.set(pair.poolAddress, {
      tvlUsd: pair.tvlUsd ?? 0,
      fees24hUsd: pair.fees24hUsd ?? 0,
      feeTierBps: pair.feeTierBps ?? 0,
      symbolA: pair.symbolA,
      symbolB: pair.symbolB,
      multiplierA: pair.multiplierA,
      multiplierB: pair.multiplierB,
      priceBPerA: typeof pair.priceBPerA === "number" && pair.priceBPerA > 0 ? pair.priceBPerA : null,
      ...(typeof pair.binStep === "number" && pair.binStep > 0 ? { tickSpacing: pair.binStep } : {}),
      alternatives: alternativesGroup
        .filter((alt) => alt && alt.poolAddress !== pair.poolAddress)
        .map((alt) => ({
          poolId: alt.poolAddress,
          protocol: alt.protocol ?? "unknown",
          tvlUsd: alt.tvlUsd ?? 0,
          fees24hUsd: alt.fees24hUsd ?? 0,
          feeTierBps: alt.feeTierBps ?? 0,
        })),
    });
  }

  return cache;
}

/**
 * Resolve metrics for a position. The cache is keyed by pool address. A position id of
 * `protocol:poolAddress` falls back to that address when the protocol prefix is absent from the key.
 */
export function lookupPoolMetrics(cache: PoolMetricsCache, poolId: string): PoolMetricsEntry | undefined {
  if (!poolId) return undefined;
  const direct = cache.get(poolId);
  if (direct) return direct;

  const colon = poolId.lastIndexOf(":");
  if (colon >= 0) {
    const address = poolId.slice(colon + 1);
    const byAddress = address ? cache.get(address) : undefined;
    if (byAddress) return byAddress;
  }

  for (const [key, entry] of cache) {
    if (key.endsWith(`:${poolId}`)) return entry;
  }
  return undefined;
}

/** Token B per token A from a CLMM tick, the same scale Raydium stores on a tick-mode row. */
function priceAtTick(tick: number, decimalsA: number, decimalsB: number): number {
  return 1.0001 ** tick * 10 ** (decimalsA - decimalsB);
}

/**
 * Health checks compare prices. Raydium rows store the range as ticks; turn those into prices
 * when the current tick is known so an out-of-range or near-edge position still gets a finding.
 */
function withPriceRange(position: UnifiedPosition): UnifiedPosition {
  if (position.range.mode === "price") return position;
  const { tickLower, tickUpper, currentTick } = position.range;
  if (currentTick === null) return position;
  return {
    ...position,
    range: {
      mode: "price",
      lower: priceAtTick(tickLower, position.tokenA.decimals, position.tokenB.decimals),
      upper: priceAtTick(tickUpper, position.tokenA.decimals, position.tokenB.decimals),
      current: priceAtTick(currentTick, position.tokenA.decimals, position.tokenB.decimals),
    },
  };
}

/**
 * Assess health for a position. Out of range and a suggested range use the position's own
 * price and ticks, so they still run when the pool is absent from /api/rwa-pairs.
 * Dead-pool and better-pool stay quiet without cached metrics.
 * suggestionData (30-day closes and the saved range-APR payload for the pool) upgrades the suggested range
 * from the market-price rule to a median-centred, APR-chosen width; without it the market-price rule stands.
 */
export function assessPositionWithCache(
  position: UnifiedPosition,
  metricsCache: PoolMetricsCache | null,
  suggestionData?: RangeSuggestionData | null,
): HealthFinding[] {
  const metrics = metricsCache ? lookupPoolMetrics(metricsCache, position.poolId) : undefined;
  const grid = rangeGridFromPosition(position);
  const priced = withPriceRange(position);
  const positionPrice = priced.range.mode === "price" && priced.range.current !== null && priced.range.current > 0
    ? priced.range.current
    : null;
  const listedPrice = metrics?.priceBPerA && metrics.priceBPerA > 0 ? metrics.priceBPerA : null;
  const currentPrice = positionPrice ?? listedPrice;
  if (currentPrice === null) return [];

  const symbol = (value: string | null | undefined) => value ?? undefined;
  return assessUnifiedPosition(
    priced,
    {
      currentPrice,
      tickCurrent: grid.tickCurrent,
      tickSpacing: grid.tickSpacing ?? metrics?.tickSpacing,
      tvlUsd: metrics?.tvlUsd,
      fees24hUsd: metrics?.fees24hUsd,
      feeTierBps: metrics?.feeTierBps,
      symbolA: metrics?.symbolA ?? symbol(position.tokenA.symbol),
      symbolB: metrics?.symbolB ?? symbol(position.tokenB.symbol),
      multiplierA: metrics?.multiplierA,
      multiplierB: metrics?.multiplierB,
    },
    undefined,
    suggestionData,
  );
}

/**
 * Get the most critical health finding for display.
 */
export function getPositionHealthHint(
  position: UnifiedPosition,
  metricsCache: PoolMetricsCache | null,
  suggestionData?: RangeSuggestionData | null,
): HealthFinding | null {
  const findings = assessPositionWithCache(position, metricsCache, suggestionData);
  return getMostCriticalFinding(findings);
}
