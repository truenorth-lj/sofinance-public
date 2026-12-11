import type { PlanYieldComparison } from "@/lib/lp-plan-yield";
import { breakEvenInPeriod, formatAxisShares, formatAxisUsdc } from "@/lib/lp-plan-chart";
import { isThinPlanSample } from "@/lib/lp-plan-yield";
import { PLAN_SHARE_BASIS, endShares, profitToShareDelta } from "@/lib/lp-plan-shares";
import type { ChartView } from "../chart-layout";
import { daysWord, formatCents, formatSigned } from "../format";

export type ChartUnit = "shares" | "usdc";

export const CORAL = "#ff9c85";
export const INK = "#0d0d0c";

/** "110.78" shares per 100 held. */
const sharesText = (value: string) => formatCents(value);

/** The layout view: shares per PLAN_SHARE_BASIS held when `shares`, otherwise USDC. */
export function comparisonChartView(
  shares: boolean,
  comparison: PlanYieldComparison,
  shareSymbol: string | null,
  low: PlanYieldComparison | null,
): ChartView {
  return shares
    ? {
        toDisplay: (profit) => Number(profitToShareDelta(profit, comparison.capital)),
        endText: `${sharesText(endShares(comparison))} ${shareSymbol}`,
        holdText: `hold ${PLAN_SHARE_BASIS} ${shareSymbol}`,
        low,
      }
    : { low };
}

/** The texts and flags the ready chart shows around its plot. */
export function readyChartLabels(
  shares: boolean,
  comparison: PlanYieldComparison,
  shareSymbol: string | null,
  low: PlanYieldComparison | null,
) {
  const shareGain = shares ? formatSigned(profitToShareDelta(comparison.vsHold, comparison.capital)) : null;
  const vsHold = shares ? `${shareGain} ${shareSymbol} per ${PLAN_SHARE_BASIS} held` : `${formatSigned(comparison.vsHold)} USDC`;
  const endLabel = shares ? `${sharesText(endShares(comparison))} ${shareSymbol}` : formatSigned(comparison.endSofinance);
  const axisLabel = shares ? (value: number) => formatAxisShares(value, PLAN_SHARE_BASIS) : formatAxisUsdc;
  const lowInRange = low && low.days === comparison.days ? low : null;
  const thin = isThinPlanSample(comparison.sampleDays);
  const beInPeriod = breakEvenInPeriod(comparison.breakEvenDay, comparison.days);
  const ariaLabel = shares
    ? `SoFinance estimated ${endLabel} per ${PLAN_SHARE_BASIS} held versus hold after ${comparison.days} ${daysWord(comparison.days)}`
    : `SoFinance estimated ${endLabel} USDC versus hold after ${comparison.days} ${daysWord(comparison.days)}`;
  return { vsHold, endLabel, axisLabel, lowInRange, thin, beInPeriod, ariaLabel };
}
