import { LoaderCircle } from "lucide-react";
import Link from "next/link";
import { useLocale } from "@/i18n/locale-context";
import { isGeckoTerminalVolume } from "@/lib/gecko-attribution";
import { OPEN_COPY } from "@/lib/open-copy";
import { DOCS_ROUTES } from "@/lib/public-urls";
import type { BestButton } from "@/lib/range-apr/preset-list";
import type { SelectionEstimate } from "@/lib/range-apr/selection";
import type { PoolRangeAprPayload } from "@/lib/range-apr/types";
import { GeckoTerminalAttribution } from "../../gecko-terminal-attribution";
import { InfoTip } from "../../info-tip";
import type { PoolRangeAprState } from "../use-pool-range-apr";
import { formatDepositUsd, headlineView, type OtherRange } from "./range-preset-picker-model";

/** The APR card: the selection's estimate as the headline, with the other candidate ranges listed under it. */
export function RangeAprHeadline({ apr, sized, preview, selection, best, others }: {
  apr: PoolRangeAprState; sized: PoolRangeAprPayload | null; preview: boolean; selection: SelectionEstimate | null; best: BestButton | null; others: readonly OtherRange[];
}) {
  const copy = OPEN_COPY[useLocale()].picker;
  const { value, estimated, detail } = headlineView(apr, sized, preview, selection, copy);
  return (
    <div className="mt-3 rounded-2xl border border-white/10 bg-white/[0.04] p-3 text-xs" aria-live="polite">
      <p className="flex flex-wrap items-center gap-1.5 text-smoke">
        {copy.aprLabel}
        <InfoTip label={copy.about(copy.aprLabel)}>{copy.caveat}</InfoTip>
        <Link href={DOCS_ROUTES.feeApr} className="text-[11px] text-lemon underline underline-offset-2 hover:text-[#fff27f]">
          {copy.feeAprLink}
        </Link>
      </p>
      <p
        className={`mt-2 flex h-7 items-center gap-2 tabular-nums ${apr.status === "loading"
          ? "text-sm text-smoke"
          : `text-[1.75rem] font-medium leading-none tracking-[-0.035em] ${estimated ? "text-cream" : "text-smoke"}`}`}
        data-testid="range-apr-headline"
      >
        {apr.status === "loading" && <LoaderCircle className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
        {value}
      </p>
      {detail && <p className="mt-2 text-[11px] leading-5 text-smoke">{detail}</p>}
      {apr.status === "ready" && apr.data.sample.confidence === "low" && (
        <p className="mt-1 text-[11px] leading-5 text-smoke">{copy.lowConfidence}</p>
      )}
      {best && (
        <p className="mt-1 text-[11px] leading-5 text-smoke" data-testid="best-explainer">
          {copy.bestExplainer(best.resolvedLabel, sized ? formatDepositUsd(sized.referenceCapitalUsd) : null)}
        </p>
      )}
      {others.length > 0 && (
        <p className="mt-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-t border-white/12 pt-3 text-smoke">
          {copy.otherRanges}
          <span className="flex flex-wrap gap-x-4 gap-y-1">
            {others.map((other) => (
              <span key={other.id} className="inline-flex items-baseline gap-1.5">
                {other.name}
                <span className="tabular-nums text-cream/80" data-testid={`apr-${other.id}`}>{other.text}</span>
              </span>
            ))}
          </span>
        </p>
      )}
      {apr.status === "ready" && isGeckoTerminalVolume(apr.data.sample.volumeSource) ? (
        <p className="mt-3"><GeckoTerminalAttribution /></p>
      ) : null}
    </div>
  );
}
