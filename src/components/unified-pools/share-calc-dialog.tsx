"use client";

import { X } from "lucide-react";
import type { OpenAction } from "./pool-list";
import { ShareCalcMainColumn } from "./share-calc/share-calc-main-column";
import type { ShareCalcPool } from "./share-calc/share-calc-model";
import { ShareCalcSidePanel } from "./share-calc/share-calc-side-panel";
import { useShareCalc } from "./share-calc/use-share-calc";

export { shareCalcProjection, type ShareCalcPool } from "./share-calc/share-calc-model";

/**
 * "Calculate" from a pool card: HODL vs HODL + earned shares for this one pool, in a dialog over the pools list.
 * Laid out like a vault page: stat tiles and a projection chart with a range switch on the left, the amount, the open
 * button and the assumptions on the right (stacked on phones, amount first). The only planning surface while
 * `/app/plan` is off (it redirects here): best of the 7 / 30 / 90-day averages, the LP's share of fees capped at what
 * the pool really paid and split with the deposit, the same fees every day with no compounding, the DEX's opening and closing costs
 * (`projectPoolPlan`); read-only. No complete day of data hides the numbers; a short window or a small pool gets a note (`planDataNotice`).
 */
export function ShareCalcDialog({ pool, open, onClose }: { pool: ShareCalcPool; open: OpenAction; onClose: () => void }) {
  const calc = useShareCalc({ pool, open, onClose });
  const { copy, closeRef } = calc;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center" data-testid="share-calc-dialog">
      <button type="button" tabIndex={-1} aria-label={copy.closeCalculator} onClick={onClose} className="absolute inset-0 bg-black/70" />
      <section role="dialog" aria-modal="true" aria-label={copy.dialog(pool.pairLabel)}
        className="relative max-h-[100dvh] w-full overflow-y-auto rounded-t-2xl border border-white/10 bg-char p-4 text-cream sm:max-w-5xl sm:rounded-2xl sm:p-6">
        <button ref={closeRef} type="button" aria-label={copy.close} onClick={onClose}
          className="absolute right-3 top-3 z-10 rounded-lg p-2 text-cream/70 outline-none hover:bg-white/5 hover:text-cream focus-visible:shadow-[0_0_0_2px_var(--color-cream)]">
          <X className="size-5" aria-hidden="true" />
        </button>

        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
          <ShareCalcSidePanel pool={pool} calc={calc} />

          <ShareCalcMainColumn pool={pool} calc={calc} />
        </div>
      </section>
    </div>
  );
}
