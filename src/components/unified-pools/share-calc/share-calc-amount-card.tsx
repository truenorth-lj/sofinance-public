"use client";

import { cn } from "@/lib/cn";
import type { CalcCopy } from "@/lib/calc-copy";
import { planAssetPresetLabel } from "@/lib/lp-plan-shares";
import { approxUsd, type AmountUnit } from "../../plan/format";
import { PANEL_CLASS } from "./share-calc-style";

/** The side panel's "You put in" card: the amount input in the pool's asset, its ≈$ value and the preset amounts. */
export function ShareCalcAmountCard({ copy, amount, amountText, setAmountText, assetSymbol, unit, presets }: {
  copy: CalcCopy;
  amount: string | null;
  amountText: string;
  setAmountText: (text: string) => void;
  assetSymbol: string;
  unit: AmountUnit;
  presets: readonly string[];
}) {
  return (
      <div className={cn(PANEL_CLASS, "bg-white/[0.05] p-4")}>
        <div className="flex items-center justify-between text-[12px] text-smoke">
          <span>{copy.youPutIn}</span>
          {amount && approxUsd(amount, unit) ? <span className="tabular-nums" data-testid="share-calc-input-usd">{approxUsd(amount, unit)}</span> : null}
        </div>
        <div className="mt-2 flex items-center justify-between gap-3">
          <span className="rounded-lg bg-white/[0.06] px-2.5 py-1 text-sm font-semibold">{assetSymbol}</span>
          <input value={amountText} onChange={(event) => setAmountText(event.target.value)} inputMode="decimal" aria-label={copy.amountIn(assetSymbol)}
            aria-invalid={!amount}
            className={cn("w-0 min-w-0 flex-1 bg-transparent text-right text-2xl font-medium tabular-nums text-cream outline-none",
              !amount && "text-coral")} />
        </div>
        <div className="mt-3 flex justify-end gap-1.5">
          {presets.map((value) => (
            <button key={value} type="button" onClick={() => setAmountText(value)}
              className="rounded-md bg-white/[0.08] px-2 py-0.5 text-[12px] font-medium text-cream/80 outline-none hover:bg-white/15 focus-visible:shadow-[0_0_0_2px_var(--color-lilac)]">
              {planAssetPresetLabel(value)}
            </button>
          ))}
        </div>
      </div>
  );
}
