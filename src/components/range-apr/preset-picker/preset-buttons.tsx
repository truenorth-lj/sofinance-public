import type { OpenRangePreset, OpenRangeUiPreset } from "@sofinance/engine/open-range-presets";
import { OPEN_COPY } from "@/lib/open-copy";
import type { BestButton, buildPresetList } from "@/lib/range-apr/preset-list";
import type { Locale } from "@/i18n/config";
import { BrandMark } from "../../brand-mark";
import type { PickerCopy } from "./range-preset-picker-model";

const BAND = "text-[10px] tabular-nums text-smoke";
const FOCUS = "outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cream/70";
// Every range button is 48px tall; the ones that share a row split it into equal columns.
const CELL = `flex h-12 min-w-0 flex-col items-center justify-center gap-0.5 rounded-2xl border px-0.5 transition-colors ${FOCUS}`;
const cellTone = (active: boolean) => (active
  ? "border-cream bg-white/[0.08] text-cream"
  : "border-white/20 text-smoke hover:border-white/40 hover:text-cream/90");

type PresetId = OpenRangeUiPreset["id"];

/** The lemon Best row, or its placeholder while the estimate loads (nothing on error). */
export function BestPresetRow({ best, active, loading, band, onSelect, copy }: {
  best: BestButton | null;
  active: boolean;
  loading: boolean;
  band: (id: PresetId) => string | undefined;
  onSelect: (preset: OpenRangePreset) => void;
  copy: PickerCopy;
}) {
  if (best) {
    return (
      <div className="relative">
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 rounded-2xl bg-lemon opacity-[calc(var(--halo)*0.8)] blur-lg motion-safe:animate-halo ${active ? "[--halo:0.7]" : "[--halo:0.3]"}`}
        />
        <button
          type="button"
          aria-pressed={active}
          onClick={() => onSelect(best.id)}
          className={`relative flex h-12 w-full items-center gap-2.5 rounded-2xl border bg-char bg-linear-to-r from-lemon/15 to-transparent to-60% pl-2.5 pr-4 transition-colors ${FOCUS} ${active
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
    );
  }
  if (!loading) return null;
  // Holds the Best row's place so the form does not jump when the estimate arrives.
  return (
    <div className="flex h-12 items-center gap-2.5 rounded-2xl border border-white/10 pl-2.5 pr-4 text-xs text-smoke">
      <BrandMark className="h-7 w-7 shrink-0 rounded-full bg-white/10 p-1 motion-safe:animate-spin motion-safe:[animation-duration:2.4s]" />
      {copy.findingBest}
    </div>
  );
}

/** Micro / Tight / Standard / Wide in one row, plus Custom when the venue has a min–max editor. */
export function PresetButtonRow({ buttons, selected, unavailable, showCustom, presetLabel, band, onSelect, copy, locale }: {
  buttons: ReturnType<typeof buildPresetList>["buttons"];
  selected: OpenRangePreset;
  unavailable: Partial<Record<PresetId, string>>;
  showCustom: boolean;
  presetLabel: (id: PresetId) => string | undefined;
  band: (id: PresetId) => string | undefined;
  onSelect: (preset: OpenRangePreset) => void;
  copy: PickerCopy;
  locale: Locale;
}) {
  return (
    <div className="grid auto-cols-fr grid-flow-col gap-1.5 sm:gap-2">
      {buttons.map((button) => (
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
          <span className="max-w-full truncate text-xs font-semibold leading-4">{presetLabel(button.id) ?? button.label}</span>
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
  );
}
