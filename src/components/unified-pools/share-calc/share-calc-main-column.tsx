"use client";

import { HodlVsPool } from "../../plan/hodl-vs-pool";
import type { ShareCalcPool } from "./share-calc-model";
import { ShareCalcProjectionCard } from "./share-calc-projection-card";
import type { ShareCalc } from "./use-share-calc";

/** Main column: tiles, then the chart. */
export function ShareCalcMainColumn({ pool, calc }: { pool: ShareCalcPool; calc: ShareCalc }) {
  const { copy, rangeLabel, days, setDays, now, shareSymbol, holdLabel, unit, projection, plan, waiting } = calc;
  return (
    <div className="flex min-w-0 flex-col gap-4 lg:order-1">
      {plan ? <div className="pr-10">
        <HodlVsPool comparison={plan} poolLabel={pool.pairLabel} shareSymbol={shareSymbol} holdLabel={holdLabel} unit={unit} copy={copy.tiles} />
      </div> : <p role="status" className="pr-10 pt-2 text-sm text-smoke">{waiting}</p>}

      <ShareCalcProjectionCard copy={copy} rangeLabel={rangeLabel} days={days} setDays={setDays} plan={plan} projection={projection} unit={unit} now={now} />
    </div>
  );
}
