/**
 * Portfolio page integration for position health checks.
 * Fetches pool metrics from /api/rwa-pairs and assesses position health.
 */

import type { UnifiedPosition } from "@/lib/unified-positions/model";
import { assessUnifiedPosition, getMostCriticalFinding } from "./integration";
import type { HealthFinding } from "./assess";
import type { RwaPairRow } from "@/lib/rwa-pairs";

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
  /** Alternative pools for the same pair (better yield suggestions). */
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
    // Skip invalid entries
    if (!pair || typeof pair.poolAddress !== "string" || !pair.symbolA || !pair.symbolB) continue;
    
    const pairKey = [pair.symbolA, pair.symbolB].sort().join("/");
    const group = pairGroups.get(pairKey) ?? [];
    group.push(pair);
    pairGroups.set(pairKey, group);
  }

  // Build cache entries
  for (const pair of pairs) {
    // Skip invalid entries - poolAddress is required, protocol is optional (degrades gracefully)
    if (!pair || typeof pair.poolAddress !== "string" || !pair.symbolA || !pair.symbolB) continue;
    
    const pairKey = [pair.symbolA, pair.symbolB].sort().join("/");
    const alternativesGroup = pairGroups.get(pairKey) ?? [];

    cache.set(pair.poolAddress, {
      tvlUsd: pair.tvlUsd ?? 0,
      fees24hUsd: pair.fees24hUsd ?? 0,
      feeTierBps: pair.feeTierBps ?? 0,
      symbolA: pair.symbolA,
      symbolB: pair.symbolB,
      multiplierA: pair.multiplierA,
      multiplierB: pair.multiplierB,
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
 * Assess health for a position using cached pool metrics.
 */
export function assessPositionWithCache(
  position: UnifiedPosition,
  metricsCache: PoolMetricsCache,
): HealthFinding[] {
  const metrics = metricsCache.get(position.poolId);
  if (!metrics) return [];

  // Get current price from position range
  const currentPrice =
    position.range.mode === "price" ? position.range.current : null;

  if (currentPrice === null) return [];

  return assessUnifiedPosition(
    position,
    {
      currentPrice,
      tvlUsd: metrics.tvlUsd,
      fees24hUsd: metrics.fees24hUsd,
      feeTierBps: metrics.feeTierBps,
      symbolA: metrics.symbolA,
      symbolB: metrics.symbolB,
      multiplierA: metrics.multiplierA,
      multiplierB: metrics.multiplierB,
    },
    undefined, // No custom config
  );
}

/**
 * Get the most critical health finding for display.
 */
export function getPositionHealthHint(
  position: UnifiedPosition,
  metricsCache: PoolMetricsCache,
): HealthFinding | null {
  const findings = assessPositionWithCache(position, metricsCache);
  return getMostCriticalFinding(findings);
}
