"use client";

import Decimal from "decimal.js";
import { cn } from "@/lib/cn";
import type { CalcCopy } from "@/lib/calc-copy";
import { formatInUnit, formatSignedPct, type AmountUnit } from "../../plan/format";
import { ProjectionChart } from "../projection-chart";
import { PANEL_CLASS } from "./share-calc-style";
import { SHARE_CALC_DAYS, type ShareCalcProjection } from "./share-calc-model";

/** The main column's projection card: the horizon switch, the projected value, the difference vs HODL per horizon and the chart. */
export function ShareCalcProjectionCard({ copy, rangeLabel, days, setDays, plan, projection, unit, now }: {
  copy: CalcCopy;
  rangeLabel: CalcCopy["range"];
  days: number;
  setDays: (days: number) => void;
  plan: ShareCalcProjection["best"] | null;
  projection: ShareCalcProjection | null;
  unit: AmountUnit;
  now: number;
}) {
  return (
    <div className={cn(PANEL_CLASS, "p-4")}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
        <span className="border-b-2 border-cream pb-2.5 -mb-[13px] text-sm font-medium">{copy.projected}</span>
        <div role="group" aria-label={copy.horizon} className="flex gap-1">
          {SHARE_CALC_DAYS.map((option) => (
            <button key={option} type="button" aria-pressed={days === option} onClick={() => setDays(option)}
              className={cn("h-7 rounded-md px-2.5 text-[12px] font-semibold outline-none transition-colors focus-visible:shadow-[0_0_0_2px_var(--color-lilac)]",
                days === option ? "bg-white/15 text-cream" : "text-smoke hover:text-cream")}>
              {rangeLabel(option)}
            </button>
          ))}
        </div>
      </div>
      <div className="mt-4 flex flex-wrap items-end justify-between gap-3">
        <p className="text-2xl font-medium tabular-nums">{plan ? formatInUnit(plan.exitValue, unit) : "—"}</p>
        {projection ? <dl className="flex gap-4 text-right" aria-label={copy.differenceByHorizon}>
          {projection.byHorizon.map((item) => (
            <div key={item.days}>
              <dt className="text-[11px] text-smoke">{rangeLabel(item.days)}</dt>
              <dd className={cn("text-[12px] font-medium tabular-nums", new Decimal(item.pct).gte(0) ? "text-mint" : "text-coral")}>
                {formatSignedPct(item.pct)}
              </dd>
            </div>
          ))}
        </dl> : null}
      </div>
      <div className="mt-4">
        {plan ? <ProjectionChart comparison={plan} low={projection?.low ?? null} now={now} unit={unit} copy={copy.chart} />
          : <div className="h-56 sm:h-64" aria-hidden="true" />}
      </div>
    </div>
  );
}
