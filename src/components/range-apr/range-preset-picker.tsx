"use client";
import "@/lib/engine-host";

import { useEffect, useMemo } from "react";
import { LoaderCircle } from "lucide-react";
import type { OpenRangePreset, OpenRangeUiPreset } from "@sofinance/engine/open-range-presets";
import Link from "next/link";
import { DOCS_ROUTES } from "@/lib/public-urls";
import { formatEstimate } from "@/lib/range-apr/format";
import { OPEN_COPY } from "@/lib/open-copy";
import { useLocale } from "@/i18n/locale-context";
import { MICRO_PRESET_ID, microBandLabel } from "@sofinance/engine/range-apr/micro-range";
import { buildPresetList, type BestButton } from "@/lib/range-apr/preset-list";
import { rangeAprPayload } from "@/lib/range-apr/display-policy";
import type { PoolRangeAprPayload } from "@/lib/range-apr/types";
import { estimateForSelection, type SelectionEstimate, type TickRange } from "@/lib/range-apr/selection";
import { BrandMark } from "../brand-mark";
import { GeckoTerminalAttribution } from "../gecko-terminal-attribution";
import { isGeckoTerminalVolume } from "@/lib/gecko-attribution";
import { InfoTip } from "../info-tip";
import type { PoolRangeAprState } from "./use-pool-range-apr";
import type { HistoryWindow, SameAssetStrategyName } from "@/lib/range-apr/historical-coverage";
import { historicalStrategyCopy } from "@/lib/range-apr/historical-strategy-copy";
import { useSameAssetStrategy } from "@/lib/range-apr/use-same-asset-strategy";

type SameAssetPresetStrategy = SameAssetStrategyName;
const STRATEGIES = ["market-centered", "fair-centered", "cover-both", "historical-average"] as const;
const COVERAGE_WIDTHS = ["tight", "standard", "wide", "micro"] as const;

export type HistoricalDisplayBand = {
  priceLower: number;
  priceUpper: number;
  tickLower: number;
  tickUpper: number;
  /** The venue cap narrowed this band (Meteora's 70 bins). */
  capped?: boolean;
};

function formatBandPrice(value: number): string {
  if (!Number.isFinite(value)) return "";
  const digits = Math.abs(value) >= 100 ? 2 : 4;
  return value.toFixed(digits);
}

const BAND = "text-[10px] tabular-nums text-smoke";
const FOCUS = "outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cream/70";
// Every range button is 48px tall; the ones that share a row split it into equal columns.
const CELL = `flex h-12 min-w-0 flex-col items-center justify-center gap-0.5 rounded-2xl border px-0.5 transition-colors ${FOCUS}`;
const cellTone = (active: boolean) => (active
  ? "border-cream bg-white/[0.08] text-cream"
  : "border-white/20 text-smoke hover:border-white/40 hover:text-cream/90");

/** A candidate range the user has not selected, with its estimate (compared inside the APR card). */
type OtherRange = { id: string; name: string; text: string };

/** "$1,000" style deposit label; cents only below $10. */
function formatDepositUsd(value: number): string {
  const amount = Number.isFinite(value) ? value : 1_000;
  return `$${amount.toLocaleString("en-US", { maximumFractionDigits: amount < 10 ? 2 : 0 })}`;
}

function Headline({ apr, sized, preview, selection, best, others }: {
  apr: PoolRangeAprState; sized: PoolRangeAprPayload | null; preview: boolean; selection: SelectionEstimate | null; best: BestButton | null; others: readonly OtherRange[];
}) {
  const copy = OPEN_COPY[useLocale()].picker;
  let value = "—";
  let estimated = false;
  let detail: string | null = null;
  if (apr.status === "loading") {
    value = copy.estimating;
  } else if (apr.status === "error") {
    detail = copy.estimateError;
  } else if (apr.status === "ready" && selection) {
    if (selection.status === "incomplete") detail = copy.enterMinMax;
    else if (selection.status === "invalid") detail = copy.unavailable("invalid-range");
    else if (selection.estimate.status === "unavailable") detail = copy.unavailable(selection.estimate.reason);
    else {
      value = formatEstimate(selection.estimate);
      estimated = true;
      detail = copy.inRange(selection.estimate.inRangeVolumePct.toFixed(0), preview, formatDepositUsd(sized?.referenceCapitalUsd ?? apr.data.referenceCapitalUsd));
    }
  }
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

export function RangePresetPicker({
  presets, selected, onSelect, minPrice, maxPrice, onMinPrice, onMaxPrice, apr, quotedRange, capitalUsd,
  showCustom = true, unavailable = {}, sameAssetContext, sameAssetStrategy: controlledStrategy, applyStrategy,
  historyWindow, onHistoryWindow, windowReady, coverageByWidth, displayBands, strategyRange, showBinCap = false,
}: {
  presets: readonly OpenRangeUiPreset[];
  selected: OpenRangePreset;
  onSelect: (preset: OpenRangePreset) => void;
  minPrice: string;
  maxPrice: string;
  onMinPrice: (value: string) => void;
  onMaxPrice: (value: string) => void;
  apr: PoolRangeAprState;
  /** Aligned ticks of the live quote for the current selection, when one exists. */
  quotedRange: TickRange | null;
  /** USD value of the typed deposit (debounced); missing/invalid uses the common $1,000 preview. */
  capitalUsd?: number | null;
  /** Raydium custom min–max. Meteora has no custom-bin editor yet. */
  showCustom?: boolean;
  /** Venue caps (e.g. Meteora 70 bins) that hide a preset from Best and disable its button. */
  unavailable?: Partial<Record<OpenRangeUiPreset["id"], string>>;
  /** Same-asset pair context (market price, fair 1:1, premium) when applicable. */
  sameAssetContext?: { marketPriceBPerA: number; premiumBps: number; tickSpacing: number } | null;
  /** Highlight owned by the parent. When set with `applyStrategy`, the parent applies the band. */
  sameAssetStrategy?: SameAssetPresetStrategy;
  applyStrategy?: (strategy: SameAssetPresetStrategy) => void;
  historyWindow?: HistoryWindow;
  onHistoryWindow?: (window: HistoryWindow) => void;
  windowReady?: { "7d": boolean; "30d": boolean };
  coverageByWidth?: Partial<Record<(typeof COVERAGE_WIDTHS)[number], number>> | null;
  /** Snapped historical band per width. Sublabels, the same-band note and the outside warning use these. */
  displayBands?: Partial<Record<(typeof COVERAGE_WIDTHS)[number], HistoricalDisplayBand>> | null;
  /** Ticks of the selected strategy, used for the APR headline before a live quote exists. */
  strategyRange?: TickRange | null;
  /** Meteora's 70-bin cap disabled a width or narrowed a historical band. */
  showBinCap?: boolean;
}) {
  const locale = useLocale();
  const copy = OPEN_COPY[locale].picker;
  const historyCopy = historicalStrategyCopy(locale);
  const served = apr.status === "ready" ? apr.data : null;
  // Re-priced locally for the typed amount (fee share changes with deposit size); ranking is by APR only.
  const data = useMemo(() => {
    if (!served) return null;
    // A payload without the bin model (tests, or a partial snapshot) cannot be re-priced; rank the served estimates as-is.
    const priced = served.model?.bins
      ? rangeAprPayload(served, capitalUsd)
      : served;
    const blocked = (Object.keys(unavailable) as OpenRangeUiPreset["id"][]).filter((id) => unavailable[id]);
    return blocked.length ? { ...priced, presets: priced.presets.filter((item) => !unavailable[item.id]) } : priced;
  }, [served, capitalUsd, unavailable]);
  const sized = data;
  const preview = !(typeof capitalUsd === "number" && Number.isFinite(capitalUsd) && capitalUsd > 0);
  // A payload without the bin model cannot re-price a strategy band; keep the preset estimate.
  const selectionRange = quotedRange ?? (data?.model?.bins ? strategyRange : null);
  const selection = data ? estimateForSelection(data, { preset: selected, minPrice, maxPrice }, selectionRange) : null;
  // While loading / on error `data` is null, so this is the plain row without "Best" (and no highlight on it).
  const list = buildPresetList(presets, data);
  const best = list.best;
  const bestActive = selected === best?.id;
  // A preset hidden by a venue cap (e.g. Meteora's 70-bin max) falls back to Best.
  const hiddenSelection = !!best && selected !== "custom" && selected !== best.id
    && !list.buttons.some((button) => button.id === selected);
  const bestId = best?.id;
  useEffect(() => {
    if (hiddenSelection && bestId) onSelect(bestId);
  }, [hiddenSelection, bestId, onSelect]);
  // The parent owns the strategy when it passes applyStrategy (one highlight, one request).
  // Otherwise this picker applies the default on mount, including a premium that arrives later.
  const owned = useSameAssetStrategy(applyStrategy ? null : sameAssetContext as Parameters<typeof useSameAssetStrategy>[0], selected, onMinPrice, onMaxPrice);
  const sameAssetStrategy = controlledStrategy ?? owned.sameAssetStrategy;
  const handleStrategyChange = applyStrategy ?? owned.applyStrategy;
  const preset = (id: OpenRangeUiPreset["id"]) => presets.find((item) => item.id === id);
  // Micro is defined in tick-spacing steps; with the pool known it is shown as a percent like the others.
  const band = (id: OpenRangeUiPreset["id"]) => {
    const historical = sameAssetStrategy === "historical-average" ? displayBands?.[id] : undefined;
    if (historical) return `${formatBandPrice(historical.priceLower)}–${formatBandPrice(historical.priceUpper)}`;
    if (id === MICRO_PRESET_ID && data) return microBandLabel(data.pool.tickSpacing);
    const text = preset(id)?.band;
    return text === undefined ? text : copy.band(text);
  };
  const sameBandNote = (() => {
    if (sameAssetStrategy !== "historical-average" || !displayBands) return null;
    const groups = new Map<string, string[]>();
    for (const id of COVERAGE_WIDTHS) {
      if (unavailable[id]) continue;
      const shown = displayBands[id];
      if (!shown) continue;
      const key = `${shown.tickLower}:${shown.tickUpper}`;
      groups.set(key, [...(groups.get(key) ?? []), preset(id)?.shortLabel ?? id]);
    }
    const names = [...groups.values()].filter((group) => group.length > 1).map((group) => group.join(", "));
    return names.length ? historyCopy.sameBand(names.join("; ")) : null;
  })();
  const selectedHistorical = (selected === "micro" || selected === "tight" || selected === "standard" || selected === "wide")
    ? displayBands?.[selected]
    : undefined;
  const marketOutside = sameAssetStrategy === "historical-average" && selectedHistorical !== undefined && sameAssetContext !== undefined && sameAssetContext !== null
    && (sameAssetContext.marketPriceBPerA < selectedHistorical.priceLower || sameAssetContext.marketPriceBPerA > selectedHistorical.priceUpper);
  // The estimates live in one place, the APR card: its headline is the selection, and the rest are listed under it.
  const candidates = [
    ...(best ? [{ id: best.id, name: best.resolvedLabel, estimate: best.estimate }] : []),
    ...list.buttons.map((button) => ({ id: button.id, name: preset(button.id)?.shortLabel ?? button.label, estimate: button.estimate })),
  ];
  const others: OtherRange[] = candidates.some((candidate) => candidate.estimate?.status === "ok")
    ? candidates.filter((candidate) => candidate.id !== selected)
      .map((candidate) => ({ id: candidate.id, name: candidate.name, text: formatEstimate(candidate.estimate) }))
    : [];
  const tips = [
    ...(best ? [{ key: "best", label: copy.about(copy.best), text: copy.bestHelp }] : []),
    ...presets.filter((item) => item.help).map((item) => ({ key: item.id, label: copy.about(item.shortLabel), text: copy.presetHelp(item.help!) })),
  ];

  return (
    <>
      <div className="mt-4 flex items-center gap-1.5 text-xs text-smoke">
        <span>{copy.priceRange}</span>
        {tips.map((tip) => <InfoTip key={tip.key} label={tip.label}>{tip.text}</InfoTip>)}
      </div>
      {sameAssetContext && sameAssetContext.marketPriceBPerA && sameAssetContext.premiumBps !== undefined && (
        <>
          <div className="mt-1.5 text-[11px] leading-5 text-cream/70">
            {copy.sameAssetPrice(
              sameAssetContext.marketPriceBPerA.toFixed(5),
              `${sameAssetContext.premiumBps >= 0 ? "+" : "−"}${Math.abs(sameAssetContext.premiumBps).toFixed(1)} bps`,
            )}
          </div>
          <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            {STRATEGIES.map((strategy) => {
              const label = strategy === "historical-average" ? historyCopy.label : copy.strategyLabels[strategy];
              const explain = strategy === "historical-average" ? historyCopy.explain : copy.strategyExplain[strategy];
              const blocked = strategy === "historical-average" && windowReady !== undefined && !windowReady["7d"] && !windowReady["30d"];
              return (
                <button
                  key={strategy}
                  type="button"
                  onClick={() => handleStrategyChange(strategy)}
                  disabled={selected === "custom" || blocked}
                  className={`min-w-0 rounded-lg px-1.5 py-2 text-center text-[11px] leading-tight transition-colors sm:text-xs ${
                    sameAssetStrategy === strategy
                      ? "bg-lemon text-ink font-semibold"
                      : "bg-white/5 text-cream/80 hover:bg-white/10"
                  } ${selected === "custom" || blocked ? "opacity-40 cursor-not-allowed" : ""}`}
                  title={explain}
                  data-testid={`same-asset-strategy-${strategy}`}
                >
                  <div className="whitespace-normal font-medium">{label}</div>
                  <div className="mt-0.5 text-[10px] opacity-80">{explain}</div>
                </button>
              );
            })}
          </div>
          {onHistoryWindow ? (
            <div className="mt-1.5 flex gap-1.5" role="group" aria-label={historyCopy.label}>
              {(["7d", "30d"] as const).map((window) => {
                const days = window === "30d" ? "30" : "7";
                const ready = windowReady?.[window] ?? false;
                const active = sameAssetStrategy === "historical-average" && (historyWindow ?? "7d") === window;
                return (
                  <button
                    key={window}
                    type="button"
                    disabled={!ready || selected === "custom"}
                    onClick={() => onHistoryWindow(window)}
                    className={`rounded-full border px-2.5 py-1 text-[11px] whitespace-nowrap ${active ? "border-lemon bg-lemon text-ink font-semibold" : "border-white/20 text-cream/80"} disabled:cursor-not-allowed disabled:opacity-40`}
                    data-testid={`history-window-${window}`}
                  >
                    {historyCopy.windowLabel(days)}
                  </button>
                );
              })}
            </div>
          ) : null}
        </>
      )}
      <div className="mt-2 space-y-2" role="group" aria-label={copy.presetsAria}>
        {best ? (
          <div className="relative">
            <span
              aria-hidden="true"
              className={`pointer-events-none absolute inset-0 rounded-2xl bg-lemon opacity-[calc(var(--halo)*0.8)] blur-lg motion-safe:animate-halo ${bestActive ? "[--halo:0.7]" : "[--halo:0.3]"}`}
            />
            <button
              type="button"
              aria-pressed={bestActive}
              onClick={() => onSelect(best.id)}
              className={`relative flex h-12 w-full items-center gap-2.5 rounded-2xl border bg-char bg-linear-to-r from-lemon/15 to-transparent to-60% pl-2.5 pr-4 transition-colors ${FOCUS} ${bestActive
                ? "border-lemon text-cream"
                : "border-lemon/40 text-cream/80 hover:border-lemon/70 hover:text-cream"}`}
              data-testid="preset-best"
            >
              <BrandMark className="h-7 w-7 shrink-0 rounded-full bg-lemon p-1 text-ink shadow-[0_0_14px_rgb(243_231_107/0.55)]" />
              <span className="text-sm font-semibold">{copy.best}</span>
              <span className="ml-auto flex min-w-0 items-baseline gap-2">
                <span className="text-xs font-semibold" data-testid="best-resolved">{best.resolvedLabel}</span>
                <span className={BAND}>{band(best.id)}</span>
              </span>
            </button>
          </div>
        ) : apr.status === "loading" ? (
          // Holds the Best row's place so the form does not jump when the estimate arrives.
          <div className="flex h-12 items-center gap-2.5 rounded-2xl border border-white/10 pl-2.5 pr-4 text-xs text-smoke">
            <BrandMark className="h-7 w-7 shrink-0 rounded-full bg-white/10 p-1 motion-safe:animate-spin motion-safe:[animation-duration:2.4s]" />
            {copy.findingBest}
          </div>
        ) : null}
        <div className="grid auto-cols-fr grid-flow-col gap-1.5 sm:gap-2">
          {list.buttons.map((button) => (
            <button
              key={button.id}
              type="button"
              aria-pressed={selected === button.id}
              disabled={Boolean(unavailable[button.id])}
              title={unavailable[button.id] ? OPEN_COPY[locale].reason(unavailable[button.id]!) : undefined}
              onClick={() => onSelect(button.id)}
              className={`${CELL} ${cellTone(selected === button.id)} disabled:cursor-not-allowed disabled:opacity-50`}
              data-testid={`preset-${button.id}`}
            >
              <span className="max-w-full truncate text-xs font-semibold leading-4">{preset(button.id)?.shortLabel ?? button.label}</span>
              <span className={`leading-3 ${BAND}`}>{band(button.id)}</span>
            </button>
          ))}
          {showCustom ? <button
            type="button"
            aria-pressed={selected === "custom"}
            onClick={() => onSelect("custom")}
            className={`${CELL} ${cellTone(selected === "custom")}`}
            data-testid="preset-custom"
          >
            <span className="max-w-full truncate text-xs font-semibold leading-4">{copy.custom}</span>
            <span className={`leading-3 ${BAND}`}>{copy.minMax}</span>
          </button> : null}
        </div>
        {sameAssetStrategy === "historical-average" && coverageByWidth ? (
          <div className="space-y-0.5" data-testid="historical-coverage">
            {COVERAGE_WIDTHS.map((id) => {
              if (unavailable[id]) return null;
              const share = coverageByWidth[id];
              if (share === undefined) return null;
              const days = (historyWindow ?? "7d") === "30d" ? "30" : "7";
              return (
                <p key={id} className="text-[11px] leading-4 text-cream/80" data-testid={`historical-coverage-${id}`}>
                  {preset(id)?.shortLabel ?? id}: {historyCopy.inRangeShare(String(Math.round(share * 100)), days)}
                </p>
              );
            })}
            {sameBandNote ? <p className="text-[11px] leading-4 text-cream/80" data-testid="historical-same-band">{sameBandNote}</p> : null}
            {marketOutside ? <p className="text-[11px] leading-4 text-cream/80" data-testid="historical-outside">{historyCopy.outsideBand}</p> : null}
          </div>
        ) : null}
        {Object.entries(unavailable).map(([id, reason]) => reason
          ? <p key={id} className="mt-2 text-xs leading-5 text-cream/80">{presets.find((item) => item.id === id)?.shortLabel ?? id}: {OPEN_COPY[locale].reason(reason)}</p> : null)}
        {showBinCap ? <p className="mt-2 text-xs leading-5 text-cream/80" data-testid="bin-cap-note">{historyCopy.binCap}</p> : null}
      </div>
      {showCustom && selected === "custom" && (
        <div className="mt-2 grid grid-cols-2 gap-2">
          <input
            aria-label={copy.minPrice}
            className="rounded-2xl border border-white/20 bg-white/[0.06] px-3 py-2 text-base sm:text-sm text-cream"
            value={minPrice}
            onChange={(event) => onMinPrice(event.target.value)}
            placeholder={copy.min}
          />
          <input
            aria-label={copy.maxPrice}
            className="rounded-2xl border border-white/20 bg-white/[0.06] px-3 py-2 text-base sm:text-sm text-cream"
            value={maxPrice}
            onChange={(event) => onMaxPrice(event.target.value)}
            placeholder={copy.max}
          />
        </div>
      )}
      <Headline apr={apr} sized={sized} preview={preview} selection={selection} best={bestActive ? best : null} others={others} />
    </>
  );
}
