"use client";

import { useState } from "react";
import type { PlanYieldComparison } from "@/lib/lp-plan-yield";
import { LEGACY_PLAN_TERMS } from "@/lib/lp-plan-pool-terms";
import type { ChartUnit } from "./comparison-chart/comparison-chart-model";
import { ReadyChart } from "./comparison-chart/ready-chart";
import { UnitToggle } from "./comparison-chart/unit-toggle";

const labelPill =
  "inline-flex h-6 items-center whitespace-nowrap rounded-full border border-ink/70 px-2.5 font-data text-[10px] font-normal uppercase tracking-[0.14em]";

export type ChartStatus = "idle" | "loading" | "ready" | "unavailable";

export function ComparisonChart({
  status,
  reason,
  comparison,
  openCostCopy = LEGACY_PLAN_TERMS.openCost.chart,
  shareSymbol = null,
  low = null,
  bare = false,
}: {
  status: ChartStatus;
  reason?: string;
  comparison: PlanYieldComparison | null;
  /** The pool's DEX opening-cost sentence (`planPoolTerms`); defaults to the original ~1% assumption. */
  openCostCopy?: string;
  /** Stock symbol of a same-stock pair (`planShareSymbol`). When set, the chart opens in shares per 100 held. */
  shareSymbol?: string | null;
  /** The same plan at the lowest recent window's APR; drawn as the bottom of a range band. */
  low?: PlanYieldComparison | null;
  /** Chart and line legend only: no summary row, best-rate line or method paragraph (the caller states those). */
  bare?: boolean;
}) {
  const [picked, setPicked] = useState<ChartUnit | null>(null);
  const unit: ChartUnit = shareSymbol ? picked ?? "shares" : "usdc";
  return (
    <section
      aria-label="SoFinance versus hold"
      style={{ animationDelay: "160ms" }}
      className="flex min-h-[21rem] animate-rise flex-col rounded-[28px] bg-cream p-4 text-ink motion-reduce:animate-none sm:p-6 lg:col-span-8 lg:col-start-1 lg:row-start-2"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className={labelPill}>SoFinance vs hold</h2>
          {shareSymbol ? <UnitToggle unit={unit} symbol={shareSymbol} onChange={setPicked} /> : null}
        </div>
        <p className="font-data text-[10px] uppercase tracking-[0.14em] text-ink/60">
          Best case from past fee data, not a forecast
        </p>
      </div>
      {status === "ready" && comparison ? (
        <ReadyChart comparison={comparison} openCostCopy={openCostCopy} unit={unit} shareSymbol={shareSymbol} low={low} bare={bare} />
      ) : (
        <p className="mt-auto max-w-xl pt-8 text-sm leading-relaxed text-ink/65">
          {status === "loading"
            ? "Reading this pool's complete UTC-day fee data. The chart will update here — nothing is invented while that loads."
            : reason
              ? reason
              : status === "unavailable"
                ? "Past average fee rate is unavailable for this pool."
                : "Choose a pool to estimate SoFinance against simply holding the same capital. Until a pool is chosen, there is no fee rate to plot."}
        </p>
      )}
    </section>
  );
}
