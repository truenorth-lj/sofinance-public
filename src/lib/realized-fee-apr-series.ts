import "@/lib/engine-host";
import { aggregateCashflowsForPosition, type PositionCashflowEvent } from "./position-performance-events";
import { utcDate, utcDayStart } from "./apr-series";
import {
  feeAprFromCapitalDays, holdingDaysFromSeconds, sideUsd, timeWeightedCapitalDays, type CapitalFlow,
} from "@sofinance/engine/position-performance-math";
import { capitalFlowsFromHistory } from "./position-capital-flows";

const REALIZED_FEE_APR_SERIES_LABEL = "Calculated position APR (cumulative, on-chain events)";

const REALIZED_FEE_APR_SERIES_ASSUMPTIONS = [
  "Points exist only on event days (open / increase / decrease) and the evaluation day.",
  "APR = cumulative fees ÷ time-weighted average capital × 365, using current USD prices (not tx-time prices).",
  "Capital is the running net principal (deposits − principal withdrawn) between events, so each add counts only from its own time; the evaluation day matches the Calculated position APR tile.",
  "Uncollected fees are included only on the evaluation day. Earlier days use collected fees only.",
  "Days without an event are gaps — values are not interpolated.",
  "Compounded fees count as new principal from the compound time onward.",
].join(" ");

export type RealizedFeeAprKind = "event" | "evaluation";

export type RealizedFeeAprPoint = {
  time: number;
  date: string;
  aprPct: number | null;
  kind: RealizedFeeAprKind;
  includeUncollected: boolean;
};

export type RealizedFeeAprSeries = {
  label: string;
  assumptions: string;
  points: RealizedFeeAprPoint[];
};

export type RealizedHistoryItem = {
  blockTime: number | null;
  events: PositionCashflowEvent[];
};

/**
 * Sparse cumulative realized fee APR from already-parsed position events.
 * Does not fetch pool history and does not invent daily points.
 */
export function buildRealizedFeeAprSeries(input: {
  history: readonly RealizedHistoryItem[];
  positionMint: string;
  poolId: string;
  evaluatedAt: number;
  uncollectedFees: { a: bigint; b: bigint };
  usdPerRawUnitA: number | null;
  usdPerRawUnitB: number | null;
  decimalsA: number;
  decimalsB: number;
  openedAt: number | null;
  /** True when the position holds no liquidity now: the evaluation point integrates only up to the last principal flow. */
  liquidityEmpty?: boolean;
}): RealizedFeeAprSeries {
  const byDay = new Map<number, RealizedFeeAprPoint>();
  const chronological = [...input.history];
  const cash = aggregateCashflowsForPosition([], input.positionMint, input.poolId);
  const flows: CapitalFlow[] = [];
  // Mirrors capitalFlowsFromHistory's placement of events without a block time, so the last point equals the summary tile.
  let previousTime = input.openedAt !== null && input.openedAt > 0 ? input.openedAt : 0;

  for (let index = 0; index < chronological.length; index += 1) {
    const item = chronological[index]!;
    const delta = aggregateCashflowsForPosition(item.events, input.positionMint, input.poolId);
    cash.depositedA += delta.depositedA;
    cash.depositedB += delta.depositedB;
    cash.withdrawnPrincipalA += delta.withdrawnPrincipalA;
    cash.withdrawnPrincipalB += delta.withdrawnPrincipalB;
    cash.feesCollectedA += delta.feesCollectedA;
    cash.feesCollectedB += delta.feesCollectedB;
    cash.openCount += delta.openCount;
    cash.increaseCount += delta.increaseCount;
    cash.decreaseCount += delta.decreaseCount;
    flows.push(...capitalFlowsFromHistory([item], input.positionMint, input.poolId, previousTime));
    if (item.blockTime !== null && item.blockTime > 0) previousTime = Math.max(item.blockTime, previousTime);
    if (item.blockTime === null || item.blockTime <= 0) continue;
    const point = pointFromCash({
      cash,
      flows,
      asOf: item.blockTime,
      openedAt: input.openedAt ?? item.blockTime,
      uncollected: { a: 0n, b: 0n },
      includeUncollected: false,
      kind: "event",
      usdPerRawUnitA: input.usdPerRawUnitA,
      usdPerRawUnitB: input.usdPerRawUnitB,
      decimalsA: input.decimalsA,
      decimalsB: input.decimalsB,
    });
    if (point) byDay.set(point.time, point);
  }

  const lastFlow = flows[flows.length - 1];
  const evaluation = pointFromCash({
    cash,
    flows,
    asOf: input.evaluatedAt,
    capitalEnd: input.liquidityEmpty && lastFlow ? Math.min(input.evaluatedAt, lastFlow.time) : input.evaluatedAt,
    openedAt: input.openedAt,
    uncollected: input.uncollectedFees,
    includeUncollected: true,
    kind: "evaluation",
    usdPerRawUnitA: input.usdPerRawUnitA,
    usdPerRawUnitB: input.usdPerRawUnitB,
    decimalsA: input.decimalsA,
    decimalsB: input.decimalsB,
  });
  if (evaluation) byDay.set(evaluation.time, evaluation);

  return {
    label: REALIZED_FEE_APR_SERIES_LABEL,
    assumptions: REALIZED_FEE_APR_SERIES_ASSUMPTIONS,
    points: [...byDay.values()].sort((a, b) => a.time - b.time),
  };
}

function pointFromCash(input: {
  cash: ReturnType<typeof aggregateCashflowsForPosition>;
  flows: readonly CapitalFlow[];
  asOf: number;
  /** Where capital-days stop (defaults to `asOf`; earlier for an emptied position). */
  capitalEnd?: number;
  openedAt: number | null;
  uncollected: { a: bigint; b: bigint };
  includeUncollected: boolean;
  kind: RealizedFeeAprKind;
  usdPerRawUnitA: number | null;
  usdPerRawUnitB: number | null;
  decimalsA: number;
  decimalsB: number;
}): RealizedFeeAprPoint | null {
  if (input.openedAt === null || input.openedAt <= 0) return null;
  const depositedUsd = sideUsd(
    { a: input.cash.depositedA, b: input.cash.depositedB },
    input.decimalsA,
    input.decimalsB,
    input.usdPerRawUnitA,
    input.usdPerRawUnitB,
  );
  const feesUsd = sideUsd(
    {
      a: input.cash.feesCollectedA + input.uncollected.a,
      b: input.cash.feesCollectedB + input.uncollected.b,
    },
    input.decimalsA,
    input.decimalsB,
    input.usdPerRawUnitA,
    input.usdPerRawUnitB,
  );
  const holdingDays = holdingDaysFromSeconds(Math.max(0, input.asOf - input.openedAt));
  const usd = (amounts: { a: bigint; b: bigint }) =>
    sideUsd(amounts, input.decimalsA, input.decimalsB, input.usdPerRawUnitA, input.usdPerRawUnitB);
  const capitalDays =
    depositedUsd === null || !(depositedUsd > 0)
      ? null
      : timeWeightedCapitalDays(
          { startSeconds: input.openedAt, endSeconds: input.capitalEnd ?? input.asOf, flows: input.flows }, usd);
  const aprPct = feesUsd === null ? null : feeAprFromCapitalDays(feesUsd, capitalDays, holdingDays);
  return {
    time: utcDayStart(input.asOf),
    date: utcDate(input.asOf),
    aprPct,
    kind: input.kind,
    includeUncollected: input.includeUncollected,
  };
}
