"use client";

import { cn } from "@/lib/cn";
import type { CalcCopy } from "@/lib/calc-copy";
import { formatCostInUnit, formatInUnit, formatPct, formatSignedInUnit, type AmountUnit } from "../../plan/format";
import type { PoolPlanBasis } from "../../plan/pool-plan-basis";
import { GeckoTerminalAttribution } from "../../gecko-terminal-attribution";
import { PANEL_CLASS } from "./share-calc-style";
import { InfoRow } from "./share-calc-info-row";
import type { ShareCalcPool, ShareCalcProjection } from "./share-calc-model";

/**
 * What sits under the side panel's open button: the data notice, the assumptions behind the numbers, the data
 * attribution and the footnote (or the risk note when there are no numbers to show).
 */
export function ShareCalcAssumptions({ copy, pool, plan, projection, notice, best, terms, exit, assetSymbol, unit }: {
  copy: CalcCopy;
  pool: ShareCalcPool;
  plan: ShareCalcProjection["best"] | null;
  projection: ShareCalcProjection | null;
  notice: PoolPlanBasis["notice"];
  best: PoolPlanBasis["best"];
  terms: PoolPlanBasis["terms"];
  exit: PoolPlanBasis["exit"];
  assetSymbol: string;
  unit: AmountUnit;
}) {
  return (
    <>
      {plan && (notice?.kind === "warn" || notice?.kind === "info") ? <p role="note" data-testid={notice.kind === "warn" ? "share-calc-warning" : "share-calc-info"}
        className="rounded-xl border border-lemon/30 bg-lemon/10 px-4 py-3 text-[12px] leading-relaxed text-cream">{copy.notice(notice)}</p> : null}

      {plan && projection && best ? <dl className={cn(PANEL_CLASS, "px-4 py-2.5")} data-testid="share-calc-assumptions">
        <InfoRow label={copy.aprLabel(best)}>{formatPct(plan.cappedAprPct)}</InfoRow>
        <InfoRow label={copy.feesCollected}>{formatInUnit(plan.feesEarned, unit)}</InfoRow>
        <InfoRow label={copy.protocolCut(terms, best)}>{`${Math.round((1 - terms.lpFeeShare) * 100)}%`}</InfoRow>
        <InfoRow label={copy.openingCost(assetSymbol)}>{formatCostInUnit(plan.entryCost, unit)}</InfoRow>
        <InfoRow label={copy.closingCost(exit)}>{formatCostInUnit(plan.exitCost, unit)}</InfoRow>
        {projection.low && projection.lowWindow ? (
          <InfoRow label={copy.atLow(projection.lowWindow)}>{copy.tiles.vsHodl(formatSignedInUnit(projection.low.vsHold, unit))}</InfoRow>
        ) : null}
      </dl> : null}
      {plan && projection && best ? <div className="px-1"><GeckoTerminalAttribution /></div> : null}
      {notice?.kind === "hide" ? <p className="px-1 text-[11px] leading-relaxed text-smoke" data-testid="share-calc-risk">
        {copy.hiddenRisk}
      </p> : <p className="px-1 text-[11px] leading-relaxed text-smoke" data-testid="share-calc-footnote">
        {copy.footnote({ asset: assetSymbol, terms, exit, capped: Boolean(projection?.capped), priceUnknown: best?.poolFeesPerDayUsd !== undefined, pool, window: best })}
      </p>}
    </>
  );
}
