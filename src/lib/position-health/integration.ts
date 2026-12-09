/**
 * Integration layer between unified positions and health assessment.
 * Converts position and pool data into the format needed for health checks.
 */

import type { UnifiedPosition } from "@/lib/unified-positions/model";
import { assessPosition, type HealthFinding, type PoolMetrics, type HealthConfig } from "./assess";
import type { RangeSuggestionData } from "./suggest-range";

/**
 * Assess health for a unified position given pool data.
 * This is a convenience wrapper that handles data transformation.
 */
export function assessUnifiedPosition(
  position: UnifiedPosition,
  poolData: {
    currentPrice?: number;
    sqrtPriceX64?: string;
    tickCurrent?: number;
    tickSpacing?: number;
    tvlUsd?: number | null;
    fees24hUsd?: number | null;
    feeTierBps?: number | null;
    symbolA?: string;
    symbolB?: string;
    multiplierA?: number;
    multiplierB?: number;
  },
  config?: Partial<HealthConfig>,
  suggestionData?: RangeSuggestionData | null,
): HealthFinding[] {
  // Skip closed positions
  if (position.liquidity === "0") return [];

  // Need current price for health checks
  if (poolData.currentPrice === undefined && position.range.mode === "price" && position.range.current === null) {
    return [];
  }

  const currentPrice =
    poolData.currentPrice ?? (position.range.mode === "price" ? position.range.current : null);

  if (currentPrice === null) return [];

  const pool: PoolMetrics = {
    poolId: position.poolId,
    protocol: position.source,
    currentPrice,
    sqrtPriceX64: poolData.sqrtPriceX64,
    tickCurrent: poolData.tickCurrent,
    tickSpacing: poolData.tickSpacing,
    tvlUsd: poolData.tvlUsd ?? null,
    fees24hUsd: poolData.fees24hUsd ?? null,
    feeTierBps: poolData.feeTierBps ?? null,
    symbolA: poolData.symbolA,
    symbolB: poolData.symbolB,
    multiplierA: poolData.multiplierA,
    multiplierB: poolData.multiplierB,
  };

  return assessPosition(position, pool, undefined, undefined, config, suggestionData);
}

/**
 * Get the most critical finding for a position (highest severity).
 * Returns null if no findings.
 */
export function getMostCriticalFinding(findings: HealthFinding[]): HealthFinding | null {
  if (findings.length === 0) return null;

  // Findings are already sorted by severity in assessPosition
  return findings[0] ?? null;
}

/**
 * Check if a position has any critical findings.
 */
export function hasCriticalIssues(findings: HealthFinding[]): boolean {
  return findings.some((f) => f.severity === "critical");
}

/**
 * Check if a position has any warnings.
 */
export function hasWarnings(findings: HealthFinding[]): boolean {
  return findings.some((f) => f.severity === "warning");
}
