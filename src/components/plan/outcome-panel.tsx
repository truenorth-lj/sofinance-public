"use client";

import { cn } from "@/lib/cn";
import type { BestPlanApr } from "@/lib/lp-plan-best-apr";
import type { PlanSetup } from "@/lib/lp-plan-intent";
import type { PlanYieldComparison } from "@/lib/lp-plan-yield";
import { LEGACY_PLAN_TERMS, type PlanPoolTerms } from "@/lib/lp-plan-pool-terms";
import type { ChartStatus } from "./comparison-chart";
import { OutcomeEmpty } from "./outcome-panel/outcome-empty";
import { OutcomeReady } from "./outcome-panel/outcome-ready";

const labelPill =
  "inline-flex h-6 items-center whitespace-nowrap rounded-full border px-2.5 font-data text-[10px] uppercase tracking-[0.14em]";

export function OutcomePanel({
  setup,
  status,
  reason,
  comparison,
  best,
  poolId,
  terms = LEGACY_PLAN_TERMS,
}: {
  setup: PlanSetup;
  /** The pool's DEX terms (`planPoolTerms`): opening cost, exit assets, whether it opens from SoFinance. */
  terms?: PlanPoolTerms;
  status: ChartStatus;
  reason?: string;
  comparison: PlanYieldComparison | null;
  best: BestPlanApr | null;
  poolId?: string;
}) {
  return (
    <aside
      aria-label="Best-case outcome"
      style={{ animationDelay: "90ms" }}
      className="flex animate-rise flex-col rounded-[28px] border border-white/12 bg-char p-6 motion-reduce:animate-none sm:p-7 lg:col-span-4 lg:col-start-9 lg:row-start-2"
    >
      <div className="flex items-center justify-between gap-3">
        <span className={cn(labelPill, "border-white/30 text-cream/80")}>Best-case outcome</span>
        <span className="font-data text-[10px] uppercase tracking-[0.14em] text-smoke">Not a forecast</span>
      </div>

      {status !== "ready" || !comparison || !best ? (
        <OutcomeEmpty status={status} reason={reason} />
      ) : (
        <OutcomeReady setup={setup} comparison={comparison} best={best} poolId={poolId} terms={terms} />
      )}
    </aside>
  );
}
