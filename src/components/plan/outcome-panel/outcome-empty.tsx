"use client";

import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { APP_ROUTES } from "@/lib/public-urls";
import type { ChartStatus } from "../comparison-chart";

/** The panel body while there is no estimate: reading the pool's data, no average fee rate, or no pool chosen. */
export function OutcomeEmpty({ status, reason }: { status: ChartStatus; reason?: string }) {
  return (
    <div className="mt-8 flex flex-1 flex-col">
      <h2 className="text-[clamp(1.6rem,2.3vw,2.1rem)] font-medium leading-[1.12] tracking-[-0.03em]">
        {status === "loading"
          ? "Reading this pool's past fee data."
          : status === "unavailable"
            ? "No average fee rate for this pool."
            : "No pool chosen, so there is no estimate yet."}
      </h2>
      <p className="mt-4 text-sm leading-relaxed text-smoke">
        {reason
          ? reason
          : "SoFinance projects from the best of this pool's 7, 30 and 90-day average fee rates (complete UTC days only), with daily auto-compounding. That is the optimistic end of recent history, not a forecast, and it carries no probabilities."}
      </p>
      <p className="mt-3 text-sm leading-relaxed text-smoke">
        Two-sided same-asset RWA pairs are compared with a flat hold of the same capital. Network fees
        are ignored.
      </p>
      <Link
        href={APP_ROUTES.rwaPairs}
        className="group mt-8 flex h-12 items-center justify-between rounded-full bg-lemon pl-5 pr-1.5 text-sm font-semibold text-ink outline-none transition-transform hover:-translate-y-px focus-visible:shadow-[0_0_0_3px_var(--color-cream)]"
      >
        Choose a pool for this plan
        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-ink text-lemon transition-transform group-hover:rotate-45">
          <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
        </span>
      </Link>
    </div>
  );
}
