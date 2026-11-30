import type { PositionPerformanceReport } from "@/lib/position-performance-report";
import type { PositionKey } from "@/lib/unified-positions/model";
import type { PositionPerformance } from "./adapter";

/**
 * The report fields the Performance tab draws (`PositionPerformanceReport`), and nothing else: the raw event history,
 * fetch metrics and timings of the legacy route stay on the server (PM review of #290). Shared by every registry
 * adapter whose reader returns the common performance result (Meteora, Orca): it carries every report field, so it
 * is passed as is and only these fields are copied.
 */
export function uiPerformanceReport(report: PositionPerformanceReport): PositionPerformanceReport {
  return {
    positionMint: report.positionMint, poolId: report.poolId, mintA: report.mintA, mintB: report.mintB,
    decimalsA: report.decimalsA, decimalsB: report.decimalsB, tickLower: report.tickLower, tickUpper: report.tickUpper,
    tickCurrent: report.tickCurrent, rangeSide: report.rangeSide, liquidity: report.liquidity,
    openedAtIso: report.openedAtIso, evaluatedAtIso: report.evaluatedAtIso, truncated: report.truncated,
    signatureCount: report.signatureCount, ownsNft: report.ownsNft,
    cashflows: { openCount: report.cashflows.openCount, increaseCount: report.cashflows.increaseCount, decreaseCount: report.cashflows.decreaseCount },
    metrics: report.metrics, tokenNative: report.tokenNative, stock: report.stock ?? null, pricing: report.pricing,
    assumptions: report.assumptions, method: report.method, realizedFeeAprSeries: report.realizedFeeAprSeries,
  };
}

/** The server reader's report: the UI report plus the full metrics the summary fields come from. */
export type ServerPerformanceReport = PositionPerformanceReport & {
  metrics: PositionPerformanceReport["metrics"] & { withdrawnPrincipalUsd: number | null; feesCollectedUsd: number | null };
};

/** The adapter `performance` result: summary fields lifted from the report's metrics, plus the UI report. */
export function positionPerformanceOf(key: PositionKey, report: ServerPerformanceReport): PositionPerformance {
  const { metrics } = report;
  return {
    key, depositedUsd: metrics.depositedUsd, withdrawnUsd: metrics.withdrawnPrincipalUsd, feesClaimedUsd: metrics.feesCollectedUsd,
    feesUnclaimedUsd: metrics.uncollectedFeesUsd, currentValueUsd: metrics.currentEquityUsd, pnlUsd: metrics.pnlUsd,
    // No open found in the read history: deposits may be missing, so the numbers are partial too.
    partial: report.truncated || report.openedAtIso === null,
    report: uiPerformanceReport(report),
  };
}
