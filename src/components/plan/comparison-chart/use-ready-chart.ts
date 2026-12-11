import { useMemo } from "react";
import type { PlanYieldComparison } from "@/lib/lp-plan-yield";
import { layoutChart, type ChartView } from "../chart-layout";
import { comparisonChartView, readyChartLabels, type ChartUnit } from "./comparison-chart-model";
import { useChartBox } from "./use-chart-box";

/** The ready chart's box, layout and labels for one comparison in one unit. */
export function useReadyChart({ comparison, unit, shareSymbol, low }: {
  comparison: PlanYieldComparison;
  unit: ChartUnit;
  shareSymbol: string | null;
  low: PlanYieldComparison | null;
}) {
  const { ref, box } = useChartBox();
  const shares = unit === "shares" && shareSymbol !== null;
  const view = useMemo<ChartView>(
    () => comparisonChartView(shares, comparison, shareSymbol, low),
    [shares, comparison, shareSymbol, low],
  );
  const chart = useMemo(() => layoutChart(comparison, box, view), [comparison, box, view]);
  return { ref, box, shares, chart, ...readyChartLabels(shares, comparison, shareSymbol, low) };
}
