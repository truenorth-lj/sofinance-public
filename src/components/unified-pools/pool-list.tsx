"use client";

import Link from "next/link";
import { ArrowDown, ArrowUp, ArrowUpDown, ArrowUpRight } from "lucide-react";
import { HIGHEST_RANGE_APR_7D_HELP } from "@/lib/apr-labels/copy";
import { cn } from "@/lib/cn";
import { formatAprPct2dp } from "@/lib/format/apr";
import { formatPoolUsd } from "@/lib/format/usd";
import { listedIconChain, type TokenIconMap } from "@/lib/token-icons/map";
import type { Apr7dState } from "@/lib/unified-pools/apr7d";
import { CHAIN_LABELS, isLowTvl, LOW_TVL_LABEL, LOW_TVL_USD, PROTOCOL_LABELS, type PoolChain, type SortDir, type SortKey, type UnifiedPool } from "@/lib/unified-pools/model";
import type { OpenAction } from "@/lib/unified-pools/open-action";
import { InfoTip } from "../info-tip";
import { PairTokenIcons } from "../pair-token-icons";
import { basedOnDataDaysLabel, isShortAprWindow } from "@/lib/min-data-days";
import { delayedSnapshotTitle } from "@/lib/snapshot-updated";
import { POOLS_COPY, type PoolsCopy } from "@/lib/pools-copy";
import { usePoolsCopy } from "@/lib/use-pools-copy";

/* Pool list pieces shared by `/pools` and the homepage, so both render pools with the same component. */

export const money = formatPoolUsd;
/** Missing APR is "—"; a real but tiny APR is "<0.01%" (never a misleading "0.00%"). */
const pct = formatAprPct2dp;

export const APR7D_SHORT = "Est. APR · 7d";
/**
 * Card headline label once the highest range is known: "Tight-range APR · 7d" for "Tight (±0.05%)", so the number reads
 * as that range's APR, not the whole pool's fee yield. Falls back to `APR7D_SHORT` without a range name.
 */
export function rangeApr7dLabel(rangeLabel: string | null | undefined, days?: number, copy: PoolsCopy = POOLS_COPY.en): string {
  const name = rangeLabel?.replace(/\s*\(.*\)\s*$/, "").trim();
  if (copy === POOLS_COPY.en) {
    const base = name ? `${name}-range APR` : "Est. APR";
    if (days !== undefined && isShortAprWindow(days)) return `${base} · ${basedOnDataDaysLabel(days)}`;
    return name ? `${name}-range APR · 7d` : APR7D_SHORT;
  }
  const base = name ? copy.apr.rangeLabel(name) : copy.columns.apr7d.replace(/ · .*$/, "");
  if (days !== undefined && isShortAprWindow(days)) return `${base} · ${copy.apr.basedOnDays(days)}`;
  return name ? `${base} · 7 天` : copy.apr.short;
}

/** Pool-wide fee APR label used when no uncapped range can be recommended. */
export function poolFeeAprLabel(window: "7d" | "24h", copy: PoolsCopy = POOLS_COPY.en): string {
  if (copy === POOLS_COPY.en) return window === "24h" ? "Pool fee APR · 24h" : "Pool fee APR · 7d";
  return window === "24h" ? copy.apr.poolFee24h : copy.apr.poolFee7d;
}
export const chip = "inline-flex h-6 items-center whitespace-nowrap rounded-full px-2.5 font-data text-[10px] uppercase tracking-[0.12em]";

export function ChainBadge({ chain, tone = "light", wrapBelowMd }: { chain: PoolChain; tone?: "light" | "dark"; wrapBelowMd?: boolean }) {
  return <span data-testid="chain-badge" className={cn(chip, wrapBelowMd && "max-md:h-auto max-md:whitespace-normal max-md:px-1.5 max-md:py-1 max-md:text-center max-md:text-[9px] max-md:leading-tight max-md:tracking-[0.08em]", chain === "robinhood"
    ? tone === "light" ? "bg-mint text-ink" : "bg-mint/90 text-ink"
    : tone === "light" ? "bg-lilac text-ink" : "bg-lilac/90 text-ink")}>{CHAIN_LABELS[chain]}</span>;
}

/**
 * The 7d APR value. In the table (`sm`) a delayed snapshot that still shows its number (under 48h old) gets a small
 * "Data delayed" line under it; the cards (`lg`) already say it in their own "Data delayed" line.
 */
/** Shown instead of an APR when the pool has no complete UTC day of data yet. */
export const NEW_POOL_LABEL = "Too new";

/** "Too new. An APR shows once it has 1 complete day of data." */
export function newPoolTitle(): string {
  return `${NEW_POOL_LABEL}. An APR shows once it has 1 complete day of data.`;
}

/** Tooltip of the "Low TVL" tag. */
const LOW_TVL_TITLE = `Under $${LOW_TVL_USD / 1_000}k in the pool: a few trades can move this APR a lot, so it ranks below bigger pools.`;

/** "Low TVL" tag for a pool under `LOW_TVL_USD` (its APR still shows; it ranks below every bigger pool). */
export function LowTvlTag({ tone }: { tone: "light" | "dark" }) {
  const copy = usePoolsCopy();
  const title = copy === POOLS_COPY.en ? LOW_TVL_TITLE : copy.apr.lowTvlTitle;
  return <span data-testid="low-tvl-tag" title={title} className={cn(chip, tone === "light" ? "border border-ink/40 text-ink" : "h-5 border border-white/30 px-2 text-[9px] text-cream/80")}>
    {copy === POOLS_COPY.en ? LOW_TVL_LABEL : copy.apr.lowTvl}<span className="sr-only">: {title}</span></span>;
}

export function Apr7dValue({ state, size = "lg", lowTvl = false }: {
  state: Apr7dState | undefined; size?: "lg" | "sm";
  /** Table rows (`sm`) only: add the "Low TVL" tag under the value (cards show it beside the chain badge). */
  lowTvl?: boolean;
}) {
  const copy = usePoolsCopy();
  const text = state?.status === "ready" ? pct(state.aprPct) : state?.status === "new" ? copy.apr.tooNew
    : state?.status === "missing" ? "—" : "…";
  const value = <Apr7dPill state={state} size={size} text={text} newTitle={copy.apr.tooNewTitle}
    missingTitle={state?.status === "missing" ? copy.notes.missing(Boolean(state.degraded)) : undefined} />;
  if (size !== "sm") return value;
  // Below 768px a note may wrap ("Data / delayed") so the APR column stays narrow enough for a 360 px screen.
  const line = "whitespace-nowrap font-data text-[10px] uppercase tracking-[0.08em] text-cream/60 max-md:whitespace-normal max-md:text-right max-md:text-[9px] max-md:leading-tight";
  // Table rows have no label line under the value, so a new pool's day count, "Data delayed" and "Low TVL" go here.
  const notes = [
    state?.status === "new" && <span key="new" data-testid="apr7d-new-days" className={line}>{copy.apr.tooNew}</span>,
    state?.status === "ready" && isShortAprWindow(state.days) && <span key="short" data-testid="apr7d-short-days" className={line}>{copy.apr.basedOnDays(state.days)}</span>,
    state?.status === "ready" && state.freshness?.delayed && <span key="delayed" data-testid="apr7d-delayed" className={line}
      title={delayedSnapshotTitle(state.freshness.snapshotAt)}>{copy.apr.delayed}</span>,
    lowTvl && state?.status !== "new" && <LowTvlTag key="low" tone="dark" />,
  ].filter(Boolean);
  if (!notes.length) return value;
  return <span className="inline-flex flex-col items-end gap-0.5">{value}{notes}</span>;
}

function Apr7dPill({ state, size, text, newTitle, missingTitle }: { state: Apr7dState | undefined; size: "lg" | "sm"; text: string; newTitle: string; missingTitle?: string }) {
  return <span data-testid="apr7d" data-apr-status={state?.status ?? "loading"} title={state?.status === "missing" ? missingTitle : state?.status === "new" ? newTitle : undefined}
    className={cn("inline-flex items-center justify-center whitespace-nowrap rounded-full font-semibold tabular-nums",
      size === "lg" ? "h-10 px-4 text-xl max-sm:h-8 max-sm:px-3 max-sm:text-base" : "h-7 min-w-[3.5rem] px-2.5 text-sm max-md:min-w-0 max-md:px-2 max-md:text-[13px]",
      state?.status === "ready" ? "bg-lemon text-ink" : size === "lg" ? "bg-ink/10 text-ink/70" : "bg-white/[0.06] text-cream/70")}>{text}</span>;
}

export type { OpenAction } from "@/lib/unified-pools/open-action";

export function OpenButton({ action, label, compact, iconOnlyBelowMd }: {
  action: OpenAction; label: string; compact?: boolean;
  /** Below 768px show only the arrow (the text stays for screen readers); unchanged from 768px up. */
  iconOnlyBelowMd?: boolean;
}) {
  const { open: t } = usePoolsCopy();
  const reason = action.kind === "disabled" || action.kind === "unsupported" || action.kind === "none" ? t.reason(action.reason) : "";
  const cls = cn("group inline-flex shrink-0 items-center whitespace-nowrap justify-between gap-3 rounded-full bg-ink pl-4 pr-1.5 text-sm font-semibold text-cream outline-none transition-transform hover:-translate-y-px focus-visible:shadow-[0_0_0_3px_var(--color-lilac)]",
    compact ? "h-9 bg-lemon text-ink" : "h-11", iconOnlyBelowMd && "max-md:gap-0 max-md:px-1");
  const text = (value: string) => iconOnlyBelowMd ? <span className="max-md:sr-only">{value}</span> : value;
  const icon = <span className={cn("flex items-center justify-center rounded-full transition-transform group-hover:rotate-45", compact ? "h-6 w-6 bg-ink text-lemon" : "h-8 w-8 bg-lemon text-ink")}>
    <ArrowUpRight className="h-4 w-4" aria-hidden="true" /></span>;
  if (action.kind === "open") return <button type="button" className={cls} onClick={action.onOpen} aria-label={t.openPositionIn(label)}>{text(compact ? t.open : t.openPosition)}{icon}</button>;
  if (action.kind === "link") return <Link href={action.href} className={cls} aria-label={t.openPositionIn(label)}>{text(compact ? t.open : t.openPosition)}{icon}</Link>;
  // Below 768px an icon-only Open that cannot be used is a greyed arrow plus an ⓘ with the reason (as the homepage stock
  // cards do), so the four narrow columns still fit a 360 px screen; from 768px up the reason / pill shows as before.
  const narrowInfo = (tip: string) => iconOnlyBelowMd && <span className="md:hidden">
    <InfoTip label={tip} tone="dark" placement="below">{reason}</InfoTip></span>;
  if (action.kind === "disabled") return <span className={cn("inline-flex gap-1.5", compact ? "flex-col items-end" : "flex-wrap items-center gap-x-3",
    iconOnlyBelowMd && "max-md:items-center max-md:gap-0.5")} data-testid="open-disabled">
    <button type="button" disabled aria-disabled="true" title={reason} aria-label={`${t.openPositionIn(label)}: ${reason}`}
      className={cn(cls, "cursor-not-allowed opacity-45 hover:translate-y-0")}>{text(compact ? t.open : t.openPosition)}{icon}</button>
    <span className={cn("text-xs", compact ? "max-w-[11rem] text-right text-[11px] leading-tight text-smoke max-md:max-w-[6.5rem] max-md:text-[10px]" : "text-ink/65",
      iconOnlyBelowMd && "max-md:hidden")}>{reason}</span>
    {narrowInfo(t.whyDisabled(label))}
  </span>;
  if (action.kind === "unsupported") return <span data-testid="open-unsupported" aria-disabled="true" title={reason} className="inline-flex shrink-0 items-center">
    {iconOnlyBelowMd && <span className="inline-flex flex-col items-center gap-0.5 md:hidden" data-testid="open-unsupported-narrow">
      {/* Not an Open action: it says so, like the pill it stands in for. */}
      <button type="button" disabled aria-label={`${label}: ${t.notSupported}. ${reason}`}
        className={cn(cls, "cursor-not-allowed opacity-45 hover:translate-y-0")}>{text(t.open)}{icon}</button>
      {narrowInfo(t.whyUnsupported(label))}
    </span>}
    <span className={cn("inline-flex shrink-0 cursor-not-allowed items-center gap-1.5 rounded-full border text-sm font-semibold",
      compact ? "min-h-9 whitespace-nowrap border-white/20 px-3 text-cream/60 max-md:px-2 max-md:text-[11px] max-md:leading-tight" : "h-11 border-ink/20 px-4 text-ink/45",
      iconOnlyBelowMd && "max-md:hidden")}>
      <span>{t.notSupported}</span>
      <InfoTip label={t.whyUnsupported(label)} tone={compact ? "dark" : "light"} placement={compact ? "below" : "above"}>{reason}</InfoTip>
    </span>
  </span>;
  return <span className={cn("text-xs", compact ? "text-smoke" : "text-ink/60")}>{reason}</span>;
}


/** Wrapped / plain symbols for the token icons, from the "SPCXx/SPCX" pair label (wrapped side first). */
export const iconPair = (pool: UnifiedPool) => {
  const [wrappedSymbol = pool.symbolA, plainSymbol = pool.symbolB] = pool.pairLabel.split("/");
  return { mintA: pool.mintA, mintB: pool.mintB, symbolA: pool.symbolA, wrappedSymbol, plainSymbol };
};

/** `wide`: only shown from 768px up (below that the table keeps Pool, Chain, Est. APR · 7d and Open, with TVL under the pool name). */
/**
 * "SPCXx/SPCX" as two plain spans that become inline-blocks below 768px, where the pair may then wrap after the "/".
 * (A `<wbr>` would also change the text's kerning from 768px up; plain inline spans render as before.)
 */
const pairWithBreak = (label: string) => {
  const slash = label.indexOf("/");
  return slash < 0 ? label : <><span className="max-md:inline-block">{label.slice(0, slash + 1)}</span><span className="max-md:inline-block">{label.slice(slash + 1)}</span></>;
};

type PoolColumn = { key: SortKey; label: string; short?: string; help?: string; numeric?: boolean; wide?: boolean };

/** The list columns in one locale (English: the labels as before). */
export function poolColumns(copy: PoolsCopy): PoolColumn[] {
  const { columns: c } = copy;
  return [
    { key: "name", label: c.name },
    { key: "chain", label: c.chain },
    { key: "protocol", label: c.protocol, wide: true },
    { key: "apr7d", label: c.apr7d, short: c.apr7dShort, help: copy === POOLS_COPY.en ? HIGHEST_RANGE_APR_7D_HELP : copy.apr.aprHelp, numeric: true },
    { key: "tvl", label: c.tvl, numeric: true, wide: true },
    { key: "volume", label: c.volume, numeric: true, wide: true },
  ];
}

/** Cell classes below 768px: tighter padding; `wide` columns hidden. From 768px up the classes are unchanged. */
const narrow = "max-md:px-1.5";
const wideOnly = "max-md:hidden";

/**
 * The pool list (table) view, shared by `/pools` (List view, sortable) and the homepage (fixed order, no
 * `onSort`): pair with token icons (letter avatar until a logo loads, or when there is none), chain badge, protocol,
 * Est. APR · 7d (the only APR shown), TVL, 24h volume and the open action. From 768px up the Pool column stays
 * pinned while the table scrolls sideways if needed; below 768px only Pool (with TVL as a small line), Chain,
 * Est. APR · 7d and an icon-only Open are shown, so the table fits the screen with no horizontal scroll.
 */
/** One list row on `/pools` and the homepage "All pools" table. */
function PoolTableRow({ pool, apr, action, icons, highlight = false, detailHref }: {
  pool: UnifiedPool; apr: Apr7dState | undefined; action: OpenAction; icons?: TokenIconMap; highlight?: boolean;
  /** When set, the pair name links to the public pool page. */
  detailHref?: string;
}) {
  const copy = usePoolsCopy();
  return <tr data-pool={pool.key} data-chain={pool.chain} data-highlighted={highlight ? "true" : undefined}
    className={cn("border-b border-white/[0.06] last:border-0", highlight && "bg-white/[0.04]")}>
    <td className={cn("sticky left-0 z-10 bg-char px-3 py-3 max-md:static", narrow)}>
      <div className="flex items-center gap-3 max-md:gap-2">
        <PairTokenIcons pair={iconPair(pool)} icons={icons} chain={listedIconChain(pool.chain)} ringClassName="ring-char" iconClassName="h-8 w-8 text-xs max-md:h-6 max-md:w-6 max-md:text-[10px]" />
        <div className="min-w-0">
          {/* Below 768px the pair may break after the "/" so long pairs fit. */}
          {detailHref
            ? <Link href={detailHref} className="whitespace-nowrap font-medium text-cream underline decoration-white/25 underline-offset-2 hover:decoration-cream max-md:whitespace-normal max-md:leading-tight">{pairWithBreak(pool.pairLabel)}</Link>
            : <p className="whitespace-nowrap font-medium text-cream max-md:whitespace-normal max-md:leading-tight">{pairWithBreak(pool.pairLabel)}</p>}
          <p className="hidden max-w-[8rem] truncate text-xs text-smoke sm:block max-md:hidden" title={`${pool.nameA} / ${pool.nameB}`}>{pool.nameA} / {pool.nameB}</p>
          <p className="mt-0.5 whitespace-nowrap text-xs tabular-nums text-smoke md:hidden" data-testid="tvl-narrow">{copy.columns.tvl} {money(pool.tvlUsd)}</p>
          {/* Below 768px the Protocol column is hidden: the badge tells the same pair on two protocols apart. */}
          <span className="mt-1 inline-flex h-5 items-center whitespace-nowrap rounded-full border border-white/25 px-1.5 font-data text-[9px] uppercase tracking-[0.04em] text-cream/80 md:hidden" data-testid="protocol-badge-narrow">{PROTOCOL_LABELS[pool.protocol]}</span>
        </div>
      </div>
    </td>
    <td className={cn("px-3 py-3", narrow)}><ChainBadge chain={pool.chain} tone="dark" wrapBelowMd /></td>
    <td className={cn("px-3 py-3 text-cream/80", wideOnly)}><span className={cn(chip, "border border-white/25")} data-testid="protocol-badge">{PROTOCOL_LABELS[pool.protocol]}</span></td>
    <td className={cn("px-3 py-3 text-right", narrow)}><Apr7dValue state={apr} size="sm" lowTvl={isLowTvl(pool)} /></td>
    <td className={cn("px-3 py-3 text-right tabular-nums text-cream/80", wideOnly)}>{money(pool.tvlUsd)}</td>
    <td className={cn("px-3 py-3 text-right tabular-nums text-cream/80", wideOnly)}>{money(pool.volume24hUsd)}</td>
    <td className={cn("px-3 py-3 text-right", narrow)}><OpenButton action={action} label={pool.pairLabel} compact iconOnlyBelowMd /></td>
  </tr>;
}

export function PoolTable({ pools, apr, actionFor, sort, onSort, icons, highlightKey, testId = "pools-table", detailHrefs }: {
  pools: readonly UnifiedPool[]; apr: Readonly<Record<string, Apr7dState | undefined>>; actionFor: (pool: UnifiedPool) => OpenAction;
  sort: { key: SortKey; dir: SortDir };
  /** Omit for a fixed order: headers are plain labels instead of sort buttons. */
  onSort?: (key: SortKey) => void;
  icons?: TokenIconMap;
  /** Pool key to mark (e.g. a shared link's pool). */
  highlightKey?: string;
  testId?: string;
  /** Server-built `pool.key → /pools/<slug>` map; missing keys stay unlinked. */
  detailHrefs?: Readonly<Record<string, string>>;
}) {
  const copy = usePoolsCopy();
  const columns = poolColumns(copy);
  // `relative` keeps the absolutely positioned sr-only labels inside this scroller (else they widen the page on phones).
  return <div className="relative mt-3 overflow-x-auto rounded-surface border border-white/12 bg-char">
    <table className="w-full min-w-[980px] text-left text-sm max-md:min-w-0" data-testid={testId}>
      <thead><tr className="border-b border-white/10">
        {columns.map((column) => {
          const active = sort.key === column.key;
          const Icon = !active ? ArrowUpDown : sort.dir === "asc" ? ArrowUp : ArrowDown;
          return <th key={column.key} scope="col" aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}
            className={cn("px-3 py-3 font-data text-[10px] font-normal uppercase tracking-[0.12em] text-smoke max-md:tracking-[0.06em]", column.numeric && "text-right",
              column.key === "name" && "sticky left-0 z-10 bg-char max-md:static", narrow, column.wide && wideOnly)}>
            {/* Below 768px header labels may wrap so the four narrow columns fit the screen. */}
            <span className={cn("inline-flex items-center gap-1 whitespace-nowrap max-md:whitespace-normal", column.numeric && "justify-end")}>
              {onSort
                ? <button type="button" onClick={() => onSort(column.key)} title={column.label} className={cn("inline-flex items-center gap-1 whitespace-nowrap hover:text-cream max-md:whitespace-normal max-md:text-right", active && "text-cream")}>
                  {column.short ?? column.label}<Icon className="h-3 w-3" aria-hidden="true" />
                </button>
                : <span title={column.label} className={cn(active && "text-cream")}>{column.short ?? column.label}</span>}
              {column.help && <InfoTip label={copy.columns.about(column.label)}>{column.help}</InfoTip>}
            </span>
          </th>;
        })}
        <th scope="col" className={cn("px-3 py-3", narrow)}><span className="sr-only">{copy.columns.open}</span></th>
      </tr></thead>
      <tbody>{pools.map((pool) => (
        <PoolTableRow key={pool.key} pool={pool} apr={apr[pool.key]} action={actionFor(pool)} icons={icons} highlight={pool.key === highlightKey} detailHref={detailHrefs?.[pool.key]} />
      ))}</tbody>
    </table>
  </div>;
}
