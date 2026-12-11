import type { RangeSuggestion } from "@/lib/base-stock/types";
import type { WindowId } from "./base-demo-model";
import { CustomRangeForm } from "./custom-range-form";
import { RangeSuggestionDetails } from "./range-suggestion";

export function RangePanel({
  window,
  range,
  rangeError,
  loadingRange,
  customMin,
  customMax,
  onWindow,
  onCustomMin,
  onCustomMax,
  onCheckRange,
}: {
  window: WindowId;
  range: RangeSuggestion | null;
  rangeError: string | null;
  loadingRange: boolean;
  customMin: string;
  customMax: string;
  onWindow: (window: WindowId) => void;
  onCustomMin: (value: string) => void;
  onCustomMax: (value: string) => void;
  onCheckRange: () => void;
}) {
  return (
    <section className="rounded-[24px] border border-white/12 bg-char p-5" aria-label="Suggested range" data-testid="range-panel">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-lg font-bold text-cream">Suggested range</h2>
        <div className="flex gap-2">
          {(["7d", "30d"] as const).map((option) => (
            <button
              key={option}
              type="button"
              className={`rounded-full px-3 py-1 text-sm ${window === option ? "bg-cream text-canvas" : "border border-white/20 text-cream"}`}
              onClick={() => onWindow(option)}
              aria-pressed={window === option}
            >
              {option}
            </button>
          ))}
        </div>
      </div>
      {loadingRange ? <p className="mt-4 text-sm text-cream/70">Reading public pool data.</p> : null}
      {rangeError ? <p className="mt-4 text-sm text-cream/80" role="alert">{rangeError}</p> : null}
      {range ? <RangeSuggestionDetails range={range} /> : null}
      <CustomRangeForm
        customMin={customMin}
        customMax={customMax}
        onCustomMin={onCustomMin}
        onCustomMax={onCustomMax}
        onCheckRange={onCheckRange}
      />
    </section>
  );
}
