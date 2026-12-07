/**
 * Aggregation logic for including selected closed positions in portfolio totals.
 * Closed positions are identified by liquidity === "0". Only their cumulative fees
 * are added to the header total; value and unclaimed fees remain open-only.
 */

import type { FiguresState, PositionFigures, PortfolioTotals } from "./figures";
import { portfolioTotals } from "./figures";

export type ClosedPositionFigures = {
  key: string;
  figures: PositionFigures | null;
  historyStatus?: "fresh" | "updating" | "stale" | "unavailable";
};

/**
 * Calculate portfolio totals with selected closed positions' cumulative fees added.
 * 
 * @param openStates - Open positions (liquidity > 0)
 * @param closedPositions - All closed positions with their figures
 * @param includedClosedKeys - Set of closed position keys to include in cumulative fees
 * @param extraValue - Value of positions without Performance reports (e.g., Robinhood Chain)
 * @returns Portfolio totals with included closed positions' fees added, plus closed position metadata
 */
export function portfolioTotalsWithClosedPositions(
  openStates: readonly FiguresState[],
  closedPositions: readonly ClosedPositionFigures[],
  includedClosedKeys: ReadonlySet<string>,
  extraValue: readonly (number | null)[] = [],
): PortfolioTotals & {
  includedClosedCount: number;
  includedClosedFeesUsd: number | null;
} {
  // Start with open positions only
  const baseTotals = portfolioTotals(openStates, extraValue);

  // Calculate additional fees from included closed positions
  const includedClosed = closedPositions.filter(
    (pos) => includedClosedKeys.has(pos.key) && pos.figures?.cumulativeFeesUsd !== null && pos.figures?.cumulativeFeesUsd !== undefined
  );

  const closedFeesUsd = includedClosed.reduce(
    (sum, pos) => sum + (pos.figures?.cumulativeFeesUsd ?? 0),
    0
  );

  const hasClosedFees = includedClosed.length > 0;

  return {
    ...baseTotals,
    // Add closed positions' cumulative fees to the total
    cumulativeFeesUsd:
      baseTotals.cumulativeFeesUsd !== null
        ? baseTotals.cumulativeFeesUsd + closedFeesUsd
        : hasClosedFees
          ? closedFeesUsd
          : null,
    includedClosedCount: includedClosed.length,
    includedClosedFeesUsd: hasClosedFees ? closedFeesUsd : null,
  };
}

/**
 * Generate the subtext for the cumulative fees card when closed positions are included.
 * Examples:
 * - "6 open"
 * - "6 open + 1 closed"
 * - "6 open + 2 closed"
 */
export function cumulativeFeesSubtext(openCount: number, includedClosedCount: number): string {
  if (includedClosedCount === 0) {
    return `${openCount} ${openCount === 1 ? "position" : "positions"}`;
  }
  const openText = `${openCount} open`;
  const closedText = `${includedClosedCount} closed`;
  return `${openText} + ${closedText}`;
}
