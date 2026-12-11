import Decimal from "decimal.js";
import { breakEvenInPeriod } from "@/lib/lp-plan-chart";
import type { PlanSetup } from "@/lib/lp-plan-intent";
import { isThinPlanSample, type PlanYieldComparison } from "@/lib/lp-plan-yield";
import type { PlanPoolTerms } from "@/lib/lp-plan-pool-terms";
import { completeDaysCopy, daysWord, formatCents, formatPct, formatSigned, formatSignedPct } from "../format";

export function breakEvenCopy(comparison: PlanYieldComparison): string {
  if (comparison.breakEvenDay === null) return "Not reached in a year";
  const inPeriod = breakEvenInPeriod(comparison.breakEvenDay, comparison.days);
  if (inPeriod === null) return "Not within this period";
  if (inPeriod === 0) return "Day 0";
  return `Day ${inPeriod}`;
}

export function headline(comparison: PlanYieldComparison): string {
  if (isThinPlanSample(comparison.sampleDays)) {
    return `Only ${comparison.sampleDays} ${comparison.sampleDays === 1 ? "complete day" : "complete days"} of data — this estimate is unreliable.`;
  }
  return `${formatCents(comparison.exitValue)} USDC`;
}

export function summary(setup: PlanSetup, comparison: PlanYieldComparison, terms: PlanPoolTerms): string {
  const gain = `${formatSigned(comparison.endSofinance)} USDC (${formatSignedPct(comparison.endGainPct)})`;
  const horizon = `${setup.days} ${daysWord(setup.days)}`;
  if (isThinPlanSample(comparison.sampleDays)) {
    return `The best past average is ${formatPct(comparison.aprPct)} a year over only ${completeDaysCopy(comparison.sampleDays)}, which would be ${gain} in ${horizon}. That sample is too short to treat as a forecast.`;
  }
  return `Best case after ${horizon}: ${gain} net, once ${terms.openCost.summary}.`;
}

export function pctOf(part: string, whole: string): string {
  return new Decimal(part).div(whole).mul(100).toFixed();
}
