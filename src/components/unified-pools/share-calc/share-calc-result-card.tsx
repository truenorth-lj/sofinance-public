"use client";

import { cn } from "@/lib/cn";
import type { CalcCopy } from "@/lib/calc-copy";
import { approxUsd, formatInUnit, type AmountUnit } from "../../plan/format";
import { PANEL_CLASS } from "./share-calc-style";
import type { ShareCalcProjection } from "./share-calc-model";

/** The side panel's card with the projected value after the chosen horizon. */
export function ShareCalcResultCard({ copy, rangeLabel, days, shareSymbol, holdLabel, plan, ahead, unit }: {
  copy: CalcCopy;
  rangeLabel: CalcCopy["range"];
  days: number;
  shareSymbol: string | null;
  holdLabel: string;
  plan: ShareCalcProjection["best"] | null;
  ahead: boolean;
  unit: AmountUnit;
}) {
  return (
      <div className={cn(PANEL_CLASS, "p-4")}>
        <div className="flex items-center justify-between text-[12px] text-smoke">
          <span>{copy.after(rangeLabel(days), Boolean(shareSymbol))}</span>
        </div>
        <p className={cn("mt-1 text-2xl font-medium tabular-nums", plan ? (ahead ? "text-mint" : "text-coral") : "text-cream/40")}>
          {plan ? formatInUnit(plan.exitValue, unit) : "—"}
        </p>
        {plan && approxUsd(plan.exitValue, unit) ? <p className="text-[11px] tabular-nums text-smoke/80">{approxUsd(plan.exitValue, unit)}</p> : null}
        <p className="text-[12px] text-smoke">{holdLabel}{shareSymbol ? copy.plusMore(shareSymbol) : ""}</p>
      </div>
  );
}
