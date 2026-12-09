import "@/lib/engine-host";

import { detectSameAssetPair } from "@/lib/range-apr/same-asset-detection";
import type { SameAssetPairContext } from "@/lib/range-apr/same-asset-presets";
import { NEAR_EDGE_RANGE_FRACTION } from "@/lib/near-edge-fraction";
import type { UnifiedPosition } from "@/lib/unified-positions/model";
import { dexDescriptors } from "@/lib/dex/client";
import { outOfRangeHint } from "./hint-copy";
import {
  MIN_SUGGESTION_COVERAGE, suggestRange, type RangeSuggestionData, type SuggestedRange,
} from "./suggest-range";

export type { SuggestedRange } from "./suggest-range";

/**
 * Position health finding severity levels.
 * - critical: Position is out of range, so it collects no trading fees
 * - warning: Position is at risk (near edge, narrow coverage)
 * - info: Suggestions for optimization (better pool, dead pool)
 */
export type HealthSeverity = "critical" | "warning" | "info";

/**
 * Position health finding type, used to identify and format different issues.
 */
export type HealthFindingType =
  | "out-of-range-above"
  | "out-of-range-below"
  | "near-edge-above"
  | "near-edge-below"
  | "narrow-coverage"
  | "dead-pool"
  | "better-pool"
  | "unclaimed-fees-small";

/**
 * A health finding about a position.
 */
export type HealthFinding = {
  type: HealthFindingType;
  severity: HealthSeverity;
  /** Human-readable reason. Use i18n key in the UI layer. */
  reason: string;
  /** Suggested action, if any. Use i18n key in the UI layer. */
  action?: string;
  /** Suggested range for rebalancing, if applicable. */
  suggestedRange?: SuggestedRange;
  /** Alternative pool suggestion, if applicable. */
  alternativePool?: {
    poolId: string;
    protocol: string;
    tvlUsd: number;
    fees24hUsd: number;
    feeTierBps: number;
    /** Fees24h / TVL ratio, higher is better. */
    feeYield: number;
  };
  /** Context data for formatting. */
  context?: Record<string, unknown>;
};

/**
 * Pool metrics needed for health assessment.
 */
export type PoolMetrics = {
  poolId: string;
  protocol: string;
  currentPrice: number;
  sqrtPriceX64?: string;
  tickCurrent?: number;
  tickSpacing?: number;
  tvlUsd: number | null;
  fees24hUsd: number | null;
  feeTierBps: number | null;
  /** Same-asset detection inputs. */
  symbolA?: string;
  symbolB?: string;
  multiplierA?: number;
  multiplierB?: number;
};

/**
 * Price history for coverage estimation.
 */
export type PriceHistory = {
  /** Array of [timestamp_ms, price] tuples. */
  prices: Array<[number, number]>;
  /** Period covered (e.g. "72h"). */
  period: string;
};

/**
 * Alternative pool for comparison.
 */
export type AlternativePool = {
  poolId: string;
  protocol: string;
  tvlUsd: number | null;
  fees24hUsd: number | null;
  feeTierBps: number | null;
};

/**
 * Configuration for health assessment thresholds.
 */
export type HealthConfig = {
  /** Fraction of range width for near-edge warning (0-1). Default is NEAR_EDGE_RANGE_FRACTION (10% of the width). */
  nearEdgeFraction: number;
  /** Minimum historical coverage (0-1) to avoid narrow-coverage warning. */
  minCoveragePct: number;
  /** Minimum TVL (USD) below which a pool is considered dead. */
  minTvlUsd: number;
  /** Minimum fees24h (USD) below which a pool is considered dead. */
  minFees24hUsd: number;
  /** Minimum position share of pool (0-1) to apply dead pool check. */
  minPoolShareForDeadPoolCheck: number;
  /** Minimum unclaimed fees (USD) to show a claim reminder. */
  minUnclaimedFeesUsd: number;
  /** Better pool threshold: how much higher fees24h/TVL must be (ratio). */
  betterPoolThreshold: number;
};

/**
 * Default health check configuration.
 */
export const DEFAULT_HEALTH_CONFIG: HealthConfig = {
  nearEdgeFraction: NEAR_EDGE_RANGE_FRACTION,
  minCoveragePct: MIN_SUGGESTION_COVERAGE, // Cover at least 50% of recent prices
  minTvlUsd: 1000,
  minFees24hUsd: 0.5,
  minPoolShareForDeadPoolCheck: 0.1, // Only warn if position is >10% of pool
  minUnclaimedFeesUsd: 0.5,
  betterPoolThreshold: 2.0, // 2x higher fee activity
};

/**
 * Assess the health of a liquidity position.
 *
 * @param position - The unified position to assess
 * @param pool - Current pool metrics
 * @param history - Optional price history for coverage estimation
 * @param alternatives - Optional alternative pools for comparison
 * @param config - Optional configuration overrides
 * @param suggestionData - Optional 30-day closes and range-APR payload for the pool, for the suggested range
 * @returns Array of health findings, ordered by severity (critical first)
 */
export function assessPosition(
  position: Pick<UnifiedPosition, "range" | "rangeStatus" | "tokenA" | "tokenB" | "liquidity" | "valueUsd">,
  pool: PoolMetrics,
  history?: PriceHistory,
  alternatives?: AlternativePool[],
  config: Partial<HealthConfig> = {},
  suggestionData?: RangeSuggestionData | null,
): HealthFinding[] {
  const cfg = { ...DEFAULT_HEALTH_CONFIG, ...config };
  const findings: HealthFinding[] = [];

  // Skip closed positions (liquidity === "0")
  if (position.liquidity === "0") return findings;

  // 1. Out of range check (critical)
  if (position.rangeStatus === "above" || position.rangeStatus === "below") {
    const finding = assessOutOfRange(position, pool, cfg, suggestionData);
    if (finding) findings.push(finding);
  }

  // 2. Near-edge warnings (warning)
  if (position.rangeStatus === "in" && position.range.mode === "price") {
    const nearEdge = assessNearEdge(position, pool, cfg);
    if (nearEdge) findings.push(nearEdge);
  }

  // 3. Narrow range coverage (warning)
  if (history && position.range.mode === "price") {
    const coverage = assessCoverage(position, history, cfg);
    if (coverage) findings.push(coverage);
  }

  // 4. Dead pool (info) - only if position has significant pool share
  const deadPool = assessDeadPool(pool, position, cfg);
  if (deadPool) findings.push(deadPool);

  // 5. Better pool available (info)
  if (alternatives && alternatives.length > 0) {
    const betterPool = assessBetterPool(pool, alternatives, cfg);
    if (betterPool) findings.push(betterPool);
  }

  // Sort by severity: critical, warning, info
  const severityOrder: Record<HealthSeverity, number> = { critical: 0, warning: 1, info: 2 };
  findings.sort((a, b) => severityOrder[a.severity] - severityOrder[b.severity]);

  return findings;
}

/**
 * Check if position is out of range and suggest a rebalanced range.
 */
function assessOutOfRange(
  position: Pick<UnifiedPosition, "range" | "rangeStatus" | "tokenA" | "tokenB">,
  pool: PoolMetrics,
  config: HealthConfig,
  suggestionData: RangeSuggestionData | null | undefined,
): HealthFinding | null {
  if (position.rangeStatus !== "above" && position.rangeStatus !== "below") return null;
  if (position.range.mode !== "price") return null; // Skip tick-mode ranges

  const { lower, upper, current } = position.range;
  const market = current !== null && current > 0 ? current : pool.currentPrice;
  if (!Number.isFinite(market) || market <= 0) return null;

  const type: HealthFindingType =
    position.rangeStatus === "above" ? "out-of-range-above" : "out-of-range-below";

  const context = sameAssetContextFor(position, pool);
  const grid = pool.tickSpacing !== undefined && pool.tickSpacing > 0
    ? {
      decimalsA: position.tokenA.decimals, decimalsB: position.tokenB.decimals, tickSpacing: pool.tickSpacing,
      // The venue's per-position width cap (Meteora 70 bins); null elsewhere.
      maxUnits: dexDescriptors.descriptorFor(pool.protocol)?.meta.maxRangeUnitsPerPosition ?? null,
    }
    : null;
  const suggestedRange = suggestRange({ market, grid, context, data: suggestionData, minCoverage: config.minCoveragePct });

  return {
    type,
    severity: "critical",
    reason: outOfRangeHint("en", position.rangeStatus, market, lower, upper),
    action: suggestedRange
      ? suggestedRange.basis === "market" || suggestedRange.basis === "market-outside-history"
        ? "Consider rebalancing to a range centered on the current price."
        : `Consider rebalancing to a range centered on the ${suggestedRange.historyDays ?? 30}-day median price.`
      : undefined,
    suggestedRange,
    context: {
      marketPrice: market,
      rangeStatus: position.rangeStatus,
      lower,
      upper,
      premiumBps: context?.premiumBps,
      suggestionBasis: suggestedRange?.basis,
    },
  };
}

/** Same-asset context (wrap pair, premium to the fair 1:1 price) when the pool carries the symbols and grid it needs. */
function sameAssetContextFor(
  position: Pick<UnifiedPosition, "tokenA" | "tokenB">,
  pool: PoolMetrics,
): SameAssetPairContext | null {
  if (
    !pool.symbolA ||
    !pool.symbolB ||
    !Number.isFinite(pool.currentPrice) ||
    pool.currentPrice <= 0 ||
    pool.tickCurrent === undefined ||
    pool.tickSpacing === undefined
  ) {
    return null;
  }
  return detectSameAssetPair({
    symbolA: pool.symbolA,
    symbolB: pool.symbolB,
    marketPriceBPerA: pool.currentPrice,
    tickCurrent: pool.tickCurrent,
    decimalsA: position.tokenA.decimals,
    decimalsB: position.tokenB.decimals,
    tickSpacing: pool.tickSpacing,
    multiplierA: pool.multiplierA,
    multiplierB: pool.multiplierB,
  });
}

/**
 * Check if position is near an edge (within a fraction of range width from going out of range).
 */
function assessNearEdge(
  position: Pick<UnifiedPosition, "range">,
  _pool: PoolMetrics,
  config: HealthConfig,
): HealthFinding | null {
  if (position.range.mode !== "price") return null;
  const { lower, upper, current } = position.range;
  if (current === null) return null;

  const rangeWidth = upper - lower;
  const threshold = rangeWidth * config.nearEdgeFraction;

  const distanceToLower = current - lower;
  const distanceToUpper = upper - current;

  if (distanceToLower < threshold) {
    const pct = (distanceToLower / rangeWidth) * 100;
    return {
      type: "near-edge-below",
      severity: "warning",
      reason: `Price is ${pct.toFixed(1)}% of the range width from your lower bound.`,
      action: "Monitor closely or widen your range to avoid going out of range.",
      context: {
        distancePct: pct,
        edge: lower,
        currentPrice: current,
      },
    };
  }

  if (distanceToUpper < threshold) {
    const pct = (distanceToUpper / rangeWidth) * 100;
    return {
      type: "near-edge-above",
      severity: "warning",
      reason: `Price is ${pct.toFixed(1)}% of the range width from your upper bound.`,
      action: "Monitor closely or widen your range to avoid going out of range.",
      context: {
        distancePct: pct,
        edge: upper,
        currentPrice: current,
      },
    };
  }

  return null;
}

/**
 * Estimate how much of recent price history the range would have covered.
 */
function assessCoverage(
  position: Pick<UnifiedPosition, "range">,
  history: PriceHistory,
  config: HealthConfig,
): HealthFinding | null {
  if (position.range.mode !== "price") return null;
  const { lower, upper } = position.range;

  if (!history.prices || history.prices.length === 0) return null;

  const inRangeCount = history.prices.filter(([, price]) => price >= lower && price <= upper).length;
  const coverage = inRangeCount / history.prices.length;

  if (coverage < config.minCoveragePct) {
    return {
      type: "narrow-coverage",
      severity: "warning",
      reason: `Range only covered ${(coverage * 100).toFixed(0)}% of prices in the last ${history.period}.`,
      action: "Consider widening your range to capture more price movement.",
      context: {
        coverage,
        period: history.period,
        lower,
        upper,
      },
    };
  }

  return null;
}

/**
 * Check if the pool has very low TVL or fees (dead pool).
 * Only warns if the position represents a significant share of the pool.
 */
function assessDeadPool(
  pool: PoolMetrics,
  position: { valueUsd?: number | null },
  config: HealthConfig,
): HealthFinding | null {
  const tvl = pool.tvlUsd ?? 0;
  const fees = pool.fees24hUsd ?? 0;

  // If pool metrics look healthy, no warning needed
  if (tvl >= config.minTvlUsd && fees >= config.minFees24hUsd) {
    return null;
  }

  // Check if position is significant enough to care about pool health
  const positionValue = position.valueUsd ?? 0;
  const poolShare = tvl > 0 ? positionValue / tvl : 0;

  // Only warn if position is >10% of pool (they have significant exposure)
  if (poolShare < config.minPoolShareForDeadPoolCheck) {
    return null;
  }

  return {
    type: "dead-pool",
    severity: "info",
    reason: `Low activity: TVL $${tvl.toFixed(0)}, fees $${fees.toFixed(2)} in 24h.`,
    action: "Consider moving to a more active pool for the same pair.",
    context: {
      tvlUsd: tvl,
      fees24hUsd: fees,
      poolShare,
    },
  };
}

/**
 * Check if a better pool exists for the same pair (higher fees/TVL ratio).
 */
function assessBetterPool(
  currentPool: PoolMetrics,
  alternatives: AlternativePool[],
  config: HealthConfig,
): HealthFinding | null {
  const currentYield = calculateFeeYield(currentPool.tvlUsd, currentPool.fees24hUsd);
  if (currentYield === null) return null;

  for (const alt of alternatives) {
    const altYield = calculateFeeYield(alt.tvlUsd, alt.fees24hUsd);
    if (altYield === null) continue;

    // Better pool must have significantly higher yield
    if (altYield / currentYield >= config.betterPoolThreshold) {
      return {
        type: "better-pool",
        severity: "info",
        reason: `A similar pool on ${alt.protocol} has ${(altYield / currentYield).toFixed(1)}x higher fee activity.`,
        action: "Consider comparing pools before adding more liquidity.",
        alternativePool: {
          poolId: alt.poolId,
          protocol: alt.protocol,
          tvlUsd: alt.tvlUsd ?? 0,
          fees24hUsd: alt.fees24hUsd ?? 0,
          feeTierBps: alt.feeTierBps ?? 0,
          feeYield: altYield,
        },
        context: {
          currentYield,
          alternativeYield: altYield,
        },
      };
    }
  }

  return null;
}

/**
 * Calculate fee yield (fees24h / TVL).
 */
function calculateFeeYield(tvl: number | null, fees: number | null): number | null {
  if (tvl === null || fees === null || tvl <= 0) return null;
  return fees / tvl;
}
