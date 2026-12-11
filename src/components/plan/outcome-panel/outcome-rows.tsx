"use client";

import { Fragment } from "react";
import type { BestPlanApr } from "@/lib/lp-plan-best-apr";
import type { PlanSetup } from "@/lib/lp-plan-intent";
import { planCutCopy, type PlanPoolTerms } from "@/lib/lp-plan-pool-terms";
import type { PlanYieldComparison } from "@/lib/lp-plan-yield";
import { bestAprCopy, completeDaysCopy, formatAmount, formatCents, formatCost, formatPct, formatSigned, formatSignedPct } from "../format";
import { breakEvenCopy, pctOf } from "./outcome-panel-model";
import { OutcomeRow } from "./outcome-row";

/** The ready panel's list of numbers: final value, gain, costs, the APR used, break-even, loss alert and exit. */
export function OutcomeRows({ setup, comparison, best, terms }: {
  setup: PlanSetup;
  comparison: PlanYieldComparison;
  best: BestPlanApr;
  terms: PlanPoolTerms;
}) {
  return (
    <dl className="mt-6">
      <OutcomeRow label="Projected final value">{formatCents(comparison.exitValue)} USDC</OutcomeRow>
      <OutcomeRow label="Net gain">
        {formatSigned(comparison.endSofinance)} USDC · {formatSignedPct(comparison.endGainPct)}
      </OutcomeRow>
      <OutcomeRow label="Opening cost, day 0">
        <span className="block">{`${formatCost(comparison.entryCost)} USDC (${terms.openCost.rowLabel})`}</span>
        {terms.openCost.rowNote && <span className="block text-xs text-smoke" data-testid="plan-open-rent">{terms.openCost.rowNote}</span>}
      </OutcomeRow>
      <OutcomeRow label="Closing cost, at exit">
        {`${formatCost(comparison.exitCost)} USDC (${terms.exitCost[setup.exitAsset].label})`}
      </OutcomeRow>
      <OutcomeRow
        label="Est. best fee APR used (compounded daily) · not a prediction"
        note={<>{bestAprCopy(best)}, {formatPct(comparison.aprPct)} to LPs {planCutCopy(terms, best).lpShareLabel}, compounded daily, over {completeDaysCopy(best.sampleDays)}</>}
        noteTestId="plan-apy-note"
      >
        {formatPct(comparison.apyPct)} est.
      </OutcomeRow>
      <OutcomeRow label="Windows checked">
        {best.windows.map((window, index) => (
          <Fragment key={window.windowDays}>
            {index > 0 ? " · " : null}
            <span className="whitespace-nowrap">
              {window.windowDays}d {formatPct(window.aprPct)}
            </span>
          </Fragment>
        ))}
      </OutcomeRow>
      <OutcomeRow label="Break-even">{breakEvenCopy(comparison)}</OutcomeRow>
      <OutcomeRow label="Warn me if down">
        {`−${formatAmount(setup.lossAlert)} USDC (${formatPct(pctOf(setup.lossAlert, setup.amount))})`}
      </OutcomeRow>
      <OutcomeRow label="Exit to">
        {setup.exitAsset === "usdc"
          ? "USDC, plus a small SOL refund"
          : terms.tokensExitLabel ? `${terms.tokensExitLabel}; price exposure stays` : "The tokens, price exposure stays"}
      </OutcomeRow>
    </dl>
  );
}
