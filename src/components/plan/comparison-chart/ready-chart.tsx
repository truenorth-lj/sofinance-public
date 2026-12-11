import type { PlanYieldComparison } from "@/lib/lp-plan-yield";
import { completeDaysCopy } from "../format";
import type { ChartUnit } from "./comparison-chart-model";
import { ComparisonChartLegend } from "./comparison-chart-legend";
import { ComparisonChartSummary } from "./comparison-chart-summary";
import { ComparisonChartSvg } from "./comparison-chart-svg";
import { useReadyChart } from "./use-ready-chart";

/** The chart once a comparison is ready: thin-sample notice, plot, summary and legend. */
export function ReadyChart({
  comparison,
  openCostCopy,
  unit,
  shareSymbol,
  low,
  bare,
}: {
  comparison: PlanYieldComparison;
  openCostCopy: string;
  unit: ChartUnit;
  shareSymbol: string | null;
  low: PlanYieldComparison | null;
  bare: boolean;
}) {
  const { ref, box, shares, chart, vsHold, endLabel, axisLabel, lowInRange, thin, beInPeriod, ariaLabel } =
    useReadyChart({ comparison, unit, shareSymbol, low });

  return (
    <div className="mt-5 flex flex-1 flex-col">
      {thin ? (
        <p
          role="status"
          className="mb-3 rounded-2xl border border-ink/20 bg-ink/[0.04] px-3 py-2 text-[13px] leading-snug text-ink"
        >
          Only {completeDaysCopy(comparison.sampleDays)} of data — this estimate is unreliable.
        </p>
      ) : null}
      <div ref={ref} className="w-full">
        <ComparisonChartSvg box={box} chart={chart} days={comparison.days} ariaLabel={ariaLabel} axisLabel={axisLabel} />
      </div>
      <ComparisonChartSummary
        comparison={comparison}
        compact={box.compact}
        bare={bare}
        endLabel={endLabel}
        vsHold={vsHold}
        beInPeriod={beInPeriod}
      />
      <ComparisonChartLegend
        comparison={comparison}
        lowInRange={lowInRange}
        thin={thin}
        bare={bare}
        shares={shares}
        shareSymbol={shareSymbol}
        openCostCopy={openCostCopy}
      />
    </div>
  );
}
