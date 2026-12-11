import type { PlanYieldComparison } from "@/lib/lp-plan-yield";
import { daysWord } from "../format";

/** Under the plot: the compact end / break-even list (narrow screens) and the "vs hold" summary row. */
export function ComparisonChartSummary({ comparison, compact, bare, endLabel, vsHold, beInPeriod }: {
  comparison: PlanYieldComparison;
  compact: boolean;
  bare: boolean;
  endLabel: string;
  vsHold: string;
  beInPeriod: number | null;
}) {
  return (
    <>
      {/* `bare` (the pools-page calculator, whose cards already state the outcome): the chart and its legend only. */}
      {compact && !bare ? (
        <ul className="mt-3 space-y-1 font-data text-[12px] text-ink/80">
          <li>End {endLabel}</li>
          <li>
            {beInPeriod === null
              ? comparison.breakEvenDay === null
                ? "Break-even not reached in a year"
                : "Break-even not within this period"
              : `Break-even day ${beInPeriod}`}
          </li>
        </ul>
      ) : null}

      {bare ? null : <div className="mt-4 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
        <p className="font-data text-[11px] uppercase tracking-[0.14em] text-ink">
          {vsHold} vs hold
        </p>
        <p className="font-data text-[10px] uppercase tracking-[0.14em] text-ink/60">
          End {endLabel} · {comparison.days} {daysWord(comparison.days)}
          {beInPeriod === null ? " · break-even not within this period" : ` · break-even day ${beInPeriod}`}
        </p>
      </div>}
    </>
  );
}
