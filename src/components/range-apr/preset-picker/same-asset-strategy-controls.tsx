import type { OpenRangePreset } from "@sofinance/engine/open-range-presets";
import type { HistoryWindow } from "@/lib/range-apr/historical-coverage";
import {
  STRATEGIES, type HistoryCopy, type PickerCopy, type PickerSameAssetContext, type SameAssetPresetStrategy,
} from "./range-preset-picker-model";

/** Same-asset pairs: the market price and premium line, the four strategy buttons and the 7d / 30d window toggle. */
export function SameAssetStrategyControls({
  context, selected, sameAssetStrategy, onStrategy, historyWindow, onHistoryWindow, windowReady, copy, historyCopy,
}: {
  context: PickerSameAssetContext;
  selected: OpenRangePreset;
  sameAssetStrategy: SameAssetPresetStrategy | undefined;
  onStrategy: (strategy: SameAssetPresetStrategy) => void;
  historyWindow?: HistoryWindow;
  onHistoryWindow?: (window: HistoryWindow) => void;
  windowReady?: { "7d": boolean; "30d": boolean };
  copy: PickerCopy;
  historyCopy: HistoryCopy;
}) {
  return (
    <>
      <div className="mt-1.5 text-[11px] leading-5 text-cream/70">
        {copy.sameAssetPrice(
          context.marketPriceBPerA.toFixed(5),
          `${context.premiumBps >= 0 ? "+" : "−"}${Math.abs(context.premiumBps).toFixed(1)} bps`,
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
              onClick={() => onStrategy(strategy)}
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
  );
}
