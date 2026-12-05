"use client";

import Link from "next/link";
import { LoaderCircle } from "lucide-react";
import { APP_ROUTES, DOCS_ROUTES, buildCalculatePath } from "@/lib/public-urls";
import { TOP_POOLS_ANCHOR_ID } from "@/lib/homepage-pools";
import { localizedHref } from "@/i18n/links";
import { useLocale } from "@/i18n/locale-context";
import { useHomepageCopy } from "@/lib/use-homepage-copy";
import { usePoolsCopy } from "@/lib/use-pools-copy";
import type { TokenIconMap } from "@/lib/token-icons/map";
import type { Apr7dState } from "@/lib/unified-pools/apr7d";
import type {
  Apr7dLookup,
  SortDir,
  SortKey,
  UnifiedPool,
} from "@/lib/unified-pools/model";
import { PoolTable, type OpenAction } from "./pool-list";
import { PoolCard } from "./pool-card";
import { GeckoTerminalAttribution } from "../gecko-terminal-attribution";
import { isGeckoTerminalAprState } from "@/lib/gecko-attribution";

export type PoolResultsMode = "top" | "full";

type Shared = {
  pools: readonly UnifiedPool[];
  apr: Readonly<Record<string, Apr7dState | undefined>>;
  actionFor: (pool: UnifiedPool) => OpenAction;
  icons?: TokenIconMap;
  /** Server-built `pool.key → /pools/<slug>` map; missing keys stay unlinked. */
  detailHrefs?: Readonly<Record<string, string>>;
};

export type FullPoolResultsProps = Shared & {
  mode: "full";
  view: "cards" | "list";
  sort: { key: SortKey; dir: SortDir };
  onSort: (key: SortKey) => void;
  onCalculate: (pool: UnifiedPool) => void;
};

export type TopPoolResultsProps = Shared & {
  mode: "top";
  /** Saved or live 7-day APR used so the server HTML already prints the numbers. */
  apr7d: Apr7dLookup;
  /** Real count of pools in the /pools default list ("See all N"). Null until the list has loaded. */
  totalCount: number | null;
  updatedText?: string | null;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
};

export type PoolResultsProps = FullPoolResultsProps | TopPoolResultsProps;

/**
 * Pool results extracted from `UnifiedPoolsPanel`. `mode="full"` is the /pools cards/list view (no visible
 * change). `mode="top"` is the homepage's single top-5 block.
 */
export function PoolResults(props: PoolResultsProps) {
  return props.mode === "full" ? <FullPoolResults {...props} /> : <TopPoolResults {...props} />;
}

function FullPoolResults({ view, pools, apr, actionFor, sort, onSort, icons, onCalculate, detailHrefs }: FullPoolResultsProps) {
  const geckoApr = pools.some((pool) => isGeckoTerminalAprState(apr[pool.key]));
  return <>
    {view === "cards"
      ? <ul className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3" data-testid="pools-cards">
          {pools.map((pool) => <PoolCard key={pool.key} pool={pool} apr={apr[pool.key]} action={actionFor(pool)} icons={icons}
            onCalculate={() => onCalculate(pool)} detailHref={detailHrefs?.[pool.key]} />)}
        </ul>
      : <PoolTable pools={pools} apr={apr} actionFor={actionFor} sort={sort} onSort={onSort} icons={icons} detailHrefs={detailHrefs} />}
    {geckoApr ? <p className="mt-3 px-1"><GeckoTerminalAttribution /></p> : null}
  </>;
}

/**
 * APR state the homepage cards print: the live estimate once it is ready (or a known miss / too-new pool),
 * otherwise a ready state from the server snapshot so crawlers already see the number in the HTML.
 * Snapshot values have no range label until the client estimate loads.
 */
export function cardAprState(state: Apr7dState | undefined, saved: number | null): Apr7dState | undefined {
  if (state?.status === "ready" || state?.status === "new" || state?.status === "missing") return state;
  if (typeof saved === "number" && Number.isFinite(saved)) {
    return { status: "ready", aprPct: saved, rangeLabel: "", lowConfidence: false, avgDailyVolumeUsd: null, days: 7 };
  }
  return state;
}

function TopPoolResults({
  pools, apr, apr7d, actionFor, icons, totalCount, updatedText, loading, error, onRetry, detailHrefs,
}: TopPoolResultsProps) {
  const copy = useHomepageCopy();
  const poolsCopy = usePoolsCopy();
  const locale = useLocale();
  const geckoApr = pools.some((pool) => isGeckoTerminalAprState(cardAprState(apr[pool.key], apr7d(pool))));
  return (
    <section id={TOP_POOLS_ANCHOR_ID} className="scroll-mt-6 pt-14 sm:pt-20" aria-labelledby="top-pools-heading" data-testid="top-pools">
      <div className="flex flex-col gap-3 px-1 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 id="top-pools-heading" className="text-[clamp(1.6rem,2.8vw,2.25rem)] font-medium leading-[1.08] tracking-[-0.035em]">
            {copy.topPools.title}
          </h2>
          <p className="mt-2 text-sm text-smoke">
            {copy.topPools.subtitle}
            {updatedText && <span data-testid="homepage-pools-updated" className="ml-2 font-data text-[11px] uppercase tracking-[0.12em]">{updatedText}</span>}
          </p>
        </div>
        {!loading && totalCount !== null && (
          <Link
            href={localizedHref(APP_ROUTES.rwaPairs, locale)}
            data-testid="homepage-view-all"
            className="shrink-0 text-sm font-semibold text-cream underline-offset-2 hover:underline"
          >
            {copy.topPools.seeAll(totalCount)}
          </Link>
        )}
      </div>

      {loading && (
        <p role="status" className="inline-flex items-center gap-2 px-1 py-8 text-sm text-smoke">
          <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
          {copy.topPools.loading}
        </p>
      )}

      {error && (
        <div role="alert" className="mt-3 rounded-surface border border-white/20 bg-white/[0.04] p-4 text-sm text-cream/80">
          <p>{error}</p>
          {onRetry && (
            <button
              type="button"
              className="mt-3 inline-flex h-10 items-center rounded-full border border-white/30 px-4 text-sm font-semibold text-cream hover:border-cream"
              onClick={onRetry}
            >
              {copy.topPools.tryAgain}
            </button>
          )}
        </div>
      )}

      {!loading && !error && pools.length === 0 && (
        <p data-testid="top-pools-empty" className="px-1 py-8 text-sm text-smoke">{copy.topPools.empty}</p>
      )}

      {pools.length > 0 && (
        // Mobile: one-column stack (the same card as /pools, shown in full — no sideways scroll of a tall
        // card). Desktop: 3+2 grid. Five in one row does not fit in the homepage's 1280px shell without squeezing
        // these cards narrower than the app's own 3-column grid.
        <ul className="mt-6 grid grid-cols-1 gap-3 md:grid-cols-3" data-testid="top-pools-cards">
          {pools.map((pool) => (
            <PoolCard
              key={pool.key}
              pool={pool}
              apr={cardAprState(apr[pool.key], apr7d(pool))}
              action={actionFor(pool)}
              icons={icons}
              calculateHref={buildCalculatePath(pool.poolAddress)}
              detailHref={detailHrefs?.[pool.key]}
            />
          ))}
        </ul>
      )}

      {(pools.length > 0 || error) && (
        <div className="mt-4 flex flex-col gap-3 px-1 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex max-w-2xl flex-col gap-2">
            <p className="text-xs leading-5 text-smoke">
              {poolsCopy.apr.aprHelp} {copy.topPools.footnoteExtra}
            </p>
            {geckoApr ? <GeckoTerminalAttribution /> : null}
          </div>
          <div className="flex shrink-0 items-center gap-4">
            <Link href={localizedHref(DOCS_ROUTES.feeApr, locale)} className="text-sm text-cream/70 underline underline-offset-2 hover:text-cream">
              {poolsCopy.docsLink}
            </Link>
            <Link href={localizedHref(DOCS_ROUTES.risks, locale)} className="text-sm text-cream/70 underline underline-offset-2 hover:text-cream">
              {copy.topPools.risks}
            </Link>
          </div>
        </div>
      )}
    </section>
  );
}
