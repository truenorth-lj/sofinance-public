import Decimal from "decimal.js";
import { lowPlanApr } from "@/lib/lp-plan-shares";
import { projectOnBasis, type PlanWindow, type PoolPlanBasis } from "../../plan/pool-plan-basis";

/** Horizons offered in the dialog, as the chart's range switch. */
export const SHARE_CALC_DAYS = [30, 90, 180, 365] as const;

export type ShareCalcPool = {
  poolAddress: string; pairLabel: string; protocol: string;
  /** Used only to pick stock vs same-asset footnote wording (cbBTC/WBTC and SOL/hSOL). */
  mintA?: string;
  mintB?: string;
  /** Pool TVL from the list, used to split the pool's fees with your deposit; the daily data's newest TVL otherwise. */
  tvlUsd?: number | null;
  /** USD per real share from the pools snapshot (X3 valuation, `withUsdPerShare`); absent when unknown, never guessed. */
  usdPerShare?: number | null;
};

/**
 * The dialog's projection at `days`: the best 7 / 30 / 90-day average (and the low one) on the pool's basis, plus the
 * difference vs HODL at every horizon of the range switch. Null without numbers to show (`best` null). Exported so the
 * homepage estimator's daily number can be checked against the dialog's own one-day run.
 */
export function shareCalcProjection(basis: PoolPlanBasis, amount: string, days: number) {
  const best = basis.best;
  if (!best) return null;
  const at = (window: PlanWindow, horizon: number) => projectOnBasis(basis, amount, window, horizon).comparison;
  const lowWindow = lowPlanApr(best, best.windows);
  const main = projectOnBasis(basis, amount, best, days);
  return {
    best: main.comparison,
    capped: main.capped,
    low: lowWindow ? at(lowWindow, days) : null,
    lowWindow,
    // Difference vs HODL at every horizon of the range switch, like a vault page's 30D / 90D / 1Y returns.
    byHorizon: SHARE_CALC_DAYS.map((horizon) => {
      const plan = at(best, horizon);
      return { days: horizon, pct: new Decimal(plan.vsHold).div(plan.capital).mul(100).toFixed() };
    }),
  };
}

/** What `shareCalcProjection` returns once there are numbers to show. */
export type ShareCalcProjection = NonNullable<ReturnType<typeof shareCalcProjection>>;
