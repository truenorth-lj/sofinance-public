import { ArrowDownUp, LayoutGrid, List, LoaderCircle, RefreshCw, Search } from "lucide-react";
import { cn } from "@/lib/cn";
import {
  CHAIN_LABELS, PROTOCOL_LABELS,
  type PoolChain, type PoolFilters, type SortKey, type UnifiedProtocol,
} from "@/lib/unified-pools/model";
import type { usePoolsCopy } from "@/lib/use-pools-copy";
import { poolColumns } from "../pool-list";
import { PillSelect, pillBase, pillIdle } from "./pill-select";
import { TvlFilter } from "./tvl-filter";

type PoolsCopy = ReturnType<typeof usePoolsCopy>;

/** The pools list's filters (chain, protocol, TVL, duplicates), sort, view, refresh, and search. */
export function PoolsFilterBar({
  copy, filters, setFilter, chains, protocols, showAll, onToggleShowAll, hiddenDuplicates, sortKey, onSortKey, view, setView,
  refresh, loading,
}: {
  copy: PoolsCopy;
  filters: PoolFilters;
  setFilter: <K extends keyof PoolFilters>(key: K, value: PoolFilters[K]) => void;
  chains: PoolChain[];
  protocols: UnifiedProtocol[];
  showAll: boolean;
  onToggleShowAll: () => void;
  hiddenDuplicates: number;
  sortKey: SortKey;
  onSortKey: (key: SortKey) => void;
  view: "cards" | "list";
  setView: (view: "cards" | "list") => void;
  refresh: () => void;
  loading: boolean;
}) {
  const t = copy.toolbar;
  return <>
    {/* 11/4 redesign: one row of pill filters (left) with sort, view and refresh (right), then a full-width search. */}
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <PillSelect label={t.chain} value={filters.chain} active={filters.chain !== "all"} onChange={(value) => setFilter("chain", value)}
          options={[{ value: "all", label: t.chain }, ...chains.map((chain) => ({ value: chain, label: CHAIN_LABELS[chain] }))] as { value: PoolChain | "all"; label: string }[]} />
        <PillSelect label={t.protocol} value={filters.protocol} active={filters.protocol !== "all"} onChange={(value) => setFilter("protocol", value)}
          options={[{ value: "all", label: t.protocol }, ...protocols.map((protocol) => ({ value: protocol, label: PROTOCOL_LABELS[protocol] }))] as { value: UnifiedProtocol | "all"; label: string }[]} />
        <TvlFilter onChange={(minTvl) => setFilter("minTvl", minTvl)} />
        {(showAll || hiddenDuplicates > 0) && (
          <button type="button" aria-pressed={showAll} onClick={onToggleShowAll} data-testid="show-all-pools"
            title={t.duplicatesTitle}
            className={cn(pillBase, "px-5", showAll ? "border-cream bg-cream text-ink" : pillIdle)}>
            {showAll ? t.showingDuplicates : t.showDuplicates(hiddenDuplicates)}
          </button>
        )}
      </div>
      <div className="flex items-center gap-2">
        <PillSelect<SortKey> label={t.sortBy} value={sortKey} icon={<ArrowDownUp className="h-4 w-4" />}
          onChange={onSortKey}
          options={poolColumns(copy).map((column) => ({ value: column.key, label: column.label }))} />
        <div role="group" aria-label={t.view} className="inline-flex h-10 items-center rounded-full border border-white/12 bg-white/[0.06] p-0.5">
          {([["cards", t.cards, LayoutGrid], ["list", t.list, List]] as const).map(([value, label, Icon]) => (
            <button key={value} type="button" aria-pressed={view === value} onClick={() => setView(value)} title={t.viewTitle(label)}
              className={cn("flex h-9 w-9 items-center justify-center rounded-full outline-none transition-colors focus-visible:shadow-[0_0_0_2px_var(--color-lemon)]",
                view === value ? "bg-lilac text-ink" : "text-cream/70 hover:text-cream")}>
              <Icon className="h-4 w-4" aria-hidden="true" /><span className="sr-only">{label}</span>
            </button>
          ))}
        </div>
        <button type="button" onClick={refresh} disabled={loading} aria-label={t.refresh} title={t.refresh}
          className={cn(pillBase, pillIdle, "flex w-10 items-center justify-center disabled:cursor-not-allowed disabled:opacity-40")}>
          {loading ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
        </button>
      </div>
    </div>

    <label className="relative mt-3 block">
      <span className="sr-only">{t.searchLabel}</span>
      <Search className="pointer-events-none absolute left-5 top-1/2 h-4 w-4 -translate-y-1/2 text-smoke" aria-hidden="true" />
      <input type="search" value={filters.query} onChange={(event) => setFilter("query", event.target.value)} placeholder={t.searchPlaceholder}
        className="h-12 w-full rounded-full border border-white/12 bg-white/[0.03] pl-12 pr-5 text-base text-cream outline-none placeholder:text-smoke/70 focus:border-white/40 sm:text-sm" />
    </label>
  </>;
}
