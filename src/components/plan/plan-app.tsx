"use client";

import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { ComparisonChart } from "./comparison-chart";
import { OutcomePanel } from "./outcome-panel";
import { PlanFootnote } from "./plan-app/plan-footnote";
import { PlanIntentSection } from "./plan-app/plan-intent-section";
import { usePlanApp } from "./plan-app/use-plan-app";

export function PlanApp() {
  const plan = usePlanApp();
  const { wallet } = plan;

  return (
    <div className="min-h-screen bg-canvas text-cream">
      <div className="mx-auto max-w-[1280px] px-3 pb-16 pt-3 sm:px-5 sm:pt-5">
        <SiteHeader wallet={wallet.address} connected={wallet.connected} restoring={wallet.restoring} restoreStalled={wallet.restoreStalled} onConnect={wallet.connect} onDisconnect={wallet.disconnect} />

        <main id="main" className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-12">
          <PlanIntentSection
            positionId={plan.positionId}
            poolId={plan.poolId}
            pair={plan.pair}
            pairRows={plan.pairRows}
            pairsLoading={plan.pairs.status === "loading"}
            onChoosePool={plan.choosePool}
            setup={plan.shownSetup}
            exits={plan.terms.exits}
            now={plan.now}
            active={plan.active}
            onActiveChange={plan.setActive}
            onChange={plan.change}
          />

          <OutcomePanel
            setup={plan.shownSetup}
            terms={plan.terms}
            status={plan.status}
            reason={plan.reason}
            comparison={plan.comparison}
            best={plan.best}
            poolId={plan.poolId}
          />

          <ComparisonChart
            status={plan.status}
            reason={plan.reason}
            comparison={plan.comparison}
            openCostCopy={plan.terms.openCost.chart}
            shareSymbol={plan.shareSymbol}
            low={plan.lowComparison}
          />
        </main>

        <PlanFootnote />
        <SiteFooter variant="app" />
      </div>
    </div>
  );
}
