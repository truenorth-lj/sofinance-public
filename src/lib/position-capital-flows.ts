import "@/lib/engine-host";
import type { CapitalFlow, CapitalTimeline } from "@sofinance/engine/position-performance-math";
import { aggregateCashflowsForPosition, type PositionCashflowEvent } from "./position-performance-events";

export type CapitalHistoryItem = {
  blockTime: number | null;
  events: readonly PositionCashflowEvent[];
};

/**
 * Chronological principal flows (open / add / compound deposits, principal withdrawn) for one position, taken from the
 * already-parsed on-chain history. Fees are not principal and never enter this list. An event without a block time is
 * placed at the previous event's time (or the open time), never dropped, so deposited totals stay equal to the cashflow
 * aggregate. Nothing is invented: a truncated history simply has fewer flows (the caller already blanks the APR then).
 */
export function capitalFlowsFromHistory(
  history: readonly CapitalHistoryItem[],
  positionMint: string,
  poolId: string,
  openedAt: number,
): CapitalFlow[] {
  const flows: CapitalFlow[] = [];
  let previous = openedAt;
  for (const item of history) {
    const cash = aggregateCashflowsForPosition([...item.events], positionMint, poolId);
    const time = item.blockTime !== null && item.blockTime > 0 ? Math.max(item.blockTime, previous) : previous;
    previous = time;
    if (!cash.depositedA && !cash.depositedB && !cash.withdrawnPrincipalA && !cash.withdrawnPrincipalB) continue;
    flows.push({
      time,
      deposited: { a: cash.depositedA, b: cash.depositedB },
      withdrawnPrincipal: { a: cash.withdrawnPrincipalA, b: cash.withdrawnPrincipalB },
    });
  }
  return flows;
}

/**
 * Evaluation-time capital window. An emptied position (no liquidity left) stops accumulating capital-days at its last
 * principal flow (the close), not at `evaluatedAt`; otherwise the window runs to `evaluatedAt`.
 */
export function capitalTimelineFromHistory(input: {
  history: readonly CapitalHistoryItem[];
  positionMint: string;
  poolId: string;
  openedAt: number | null;
  evaluatedAt: number;
  /** True when the position holds no liquidity now. */
  liquidityEmpty: boolean;
}): CapitalTimeline | null {
  if (input.openedAt === null || !(input.openedAt > 0)) return null;
  const flows = capitalFlowsFromHistory(input.history, input.positionMint, input.poolId, input.openedAt);
  const last = flows[flows.length - 1];
  const endSeconds = input.liquidityEmpty && last ? Math.min(input.evaluatedAt, last.time) : input.evaluatedAt;
  return { startSeconds: input.openedAt, endSeconds, flows };
}
