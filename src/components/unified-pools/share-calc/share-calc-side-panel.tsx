"use client";

import { OpenCta } from "./share-calc-open-cta";
import { ShareCalcAmountCard } from "./share-calc-amount-card";
import { ShareCalcAssumptions } from "./share-calc-assumptions";
import { ShareCalcResultCard } from "./share-calc-result-card";
import type { ShareCalcPool } from "./share-calc-model";
import type { ShareCalc } from "./use-share-calc";

/** Side panel: amount, open, assumptions. First on phones. */
export function ShareCalcSidePanel({ pool, calc }: { pool: ShareCalcPool; calc: ShareCalc }) {
  const { copy, rangeLabel, amount, amountText, setAmountText, presets, days, assetSymbol, shareSymbol, holdLabel, unit,
    notice, best, terms, exit, projection, plan, ahead, openFromHere } = calc;
  return (
    <aside className="flex min-w-0 flex-col gap-3 pt-9 lg:order-2">
      <ShareCalcAmountCard copy={copy} amount={amount} amountText={amountText} setAmountText={setAmountText} assetSymbol={assetSymbol} unit={unit} presets={presets} />

      <ShareCalcResultCard copy={copy} rangeLabel={rangeLabel} days={days} shareSymbol={shareSymbol} holdLabel={holdLabel} plan={plan} ahead={ahead} unit={unit} />

      <OpenCta action={openFromHere} label={pool.pairLabel} copy={copy} />

      <ShareCalcAssumptions copy={copy} pool={pool} plan={plan} projection={projection} notice={notice} best={best} terms={terms} exit={exit} assetSymbol={assetSymbol} unit={unit} />
    </aside>
  );
}
