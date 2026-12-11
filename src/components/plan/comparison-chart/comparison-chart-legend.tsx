import type { PlanYieldComparison } from "@/lib/lp-plan-yield";
import { PLAN_SHARE_BASIS } from "@/lib/lp-plan-shares";
import { aprWindowLabel } from "@/lib/lp-plan-best-apr";
import { bestAprCopy, completeDaysCopy, formatPct } from "../format";
import { GeckoTerminalAttribution } from "../../gecko-terminal-attribution";

/** The line legend, then (unless `bare`) the best-rate line, data attribution and method paragraph. */
export function ComparisonChartLegend({ comparison, lowInRange, thin, bare, shares, shareSymbol, openCostCopy }: {
  comparison: PlanYieldComparison;
  lowInRange: PlanYieldComparison | null;
  thin: boolean;
  bare: boolean;
  shares: boolean;
  shareSymbol: string | null;
  openCostCopy: string;
}) {
  return (
    <>
      <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 font-data text-[10px] uppercase tracking-[0.14em] text-ink/60">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-px w-5 bg-ink" />
          SoFinance
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-px w-5 border-t border-dashed border-[#6b6760]" />
          Hold
        </span>
        {lowInRange ? (
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-5 bg-ink/[0.09]" />
            Range down to the {aprWindowLabel(lowInRange.aprWindowDays)} average ({formatPct(lowInRange.aprPct)} APR)
          </span>
        ) : null}
        {bare ? null : <span>
          Est. best fee APR (compounded daily) {formatPct(comparison.apyPct)} (not a prediction) · {bestAprCopy({ windowDays: comparison.aprWindowDays, aprPct: comparison.aprPct })} ·{" "}
          {completeDaysCopy(comparison.sampleDays)}
          {thin ? " · unreliable sample" : ""}
        </span>}
      </div>
      {bare ? null : <div className="mt-3"><GeckoTerminalAttribution tone="on-light" /></div>}
      {bare ? null : <p className="mt-3 text-[13px] leading-snug text-ink/65">
        {shares
          ? `Counted per ${PLAN_SHARE_BASIS} ${shareSymbol} held. Both tokens in this pool are the same stock, so fees on either side add to one share count; the stock's price moves both lines alike and is left out. `
          : ""}
        {`Best case from fee income only, with daily auto-compounding and a flat hold for a two-sided same-asset pair. ${openCostCopy} This is not a probability and not a promise.`}
      </p>}
    </>
  );
}
