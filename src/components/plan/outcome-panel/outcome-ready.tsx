"use client";

import type { BestPlanApr } from "@/lib/lp-plan-best-apr";
import type { PlanSetup } from "@/lib/lp-plan-intent";
import type { PlanPoolTerms } from "@/lib/lp-plan-pool-terms";
import type { PlanYieldComparison } from "@/lib/lp-plan-yield";
import { daysWord } from "../format";
import { GeckoTerminalAttribution } from "../../gecko-terminal-attribution";
import { OutcomeFooter } from "./outcome-footer";
import { headline, summary } from "./outcome-panel-model";
import { OutcomeRows } from "./outcome-rows";

/** The panel body once a comparison is ready: the projected value, the numbers behind it, and the way to create a position. */
export function OutcomeReady({ setup, comparison, best, poolId, terms }: {
  setup: PlanSetup;
  comparison: PlanYieldComparison;
  best: BestPlanApr;
  poolId?: string;
  terms: PlanPoolTerms;
}) {
  return (
    <div className="mt-8 flex flex-1 flex-col" role="status">
      <p className="font-data text-[10px] uppercase tracking-[0.14em] text-smoke">
        Projected value after {setup.days} {daysWord(setup.days)}
      </p>
      <h2 className="mt-2 text-[clamp(1.6rem,2.3vw,2.1rem)] font-medium leading-[1.12] tracking-[-0.03em]">
        {headline(comparison)}
      </h2>
      <p className="mt-4 text-sm leading-relaxed text-smoke">{summary(setup, comparison, terms)}</p>

      <OutcomeRows setup={setup} comparison={comparison} best={best} terms={terms} />
      <div className="mt-2">
        <GeckoTerminalAttribution />
      </div>

      <OutcomeFooter poolId={poolId} terms={terms} />
    </div>
  );
}
