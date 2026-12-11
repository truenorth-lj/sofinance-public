"use client";

import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { APP_ROUTES, buildOpenPositionPath } from "@/lib/public-urls";
import type { PlanPoolTerms } from "@/lib/lp-plan-pool-terms";

/** The ready panel's footer: the best-case disclaimer and the link (or the reason it is unavailable) to create a position. */
export function OutcomeFooter({ poolId, terms }: { poolId?: string; terms: PlanPoolTerms }) {
  return (
    <div className="mt-auto pt-6">
      <p className="mb-4 text-xs leading-relaxed text-smoke">
        {`Best case, not a probability or a promise. "Best fee APR" is the highest of this pool's 7, 30 and 90-day average fee rates (complete UTC days only), compounded daily with no price-shock path. Break-even is the first day the projection covers ${terms.openCost.breakEven}, plus the closing cost of the exit you chose. Network fees are ignored. Read-only: nothing here prepares, signs or sends a transaction.`}
      </p>
      {poolId && !terms.open.supported ? (
        <div aria-disabled="true" data-testid="plan-open-unavailable" title={terms.open.reason}
          className="flex h-12 cursor-not-allowed items-center justify-between rounded-full border border-white/10 pl-5 pr-1.5 text-sm font-medium text-cream/40">
          <span>Create a position in this pool<span className="sr-only">: {terms.open.reason}</span></span>
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-cream/40">
            <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
          </span>
        </div>
      ) : (
        <Link
          href={poolId ? buildOpenPositionPath(poolId) : APP_ROUTES.rwaPairs}
          className="group flex h-12 items-center justify-between rounded-full border border-white/30 pl-5 pr-1.5 text-sm font-medium text-cream outline-none transition-colors hover:border-cream focus-visible:border-lemon"
        >
          {poolId ? "Create a position in this pool" : "Choose a pool for this plan"}
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-cream text-ink transition-transform group-hover:rotate-45">
            <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
          </span>
        </Link>
      )}
      {poolId && !terms.open.supported && <p className="mt-2 text-xs text-smoke" data-testid="plan-open-reason">{terms.open.reason}</p>}
    </div>
  );
}
