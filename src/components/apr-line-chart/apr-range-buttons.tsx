import type { AprRangeDays } from "@/lib/apr-series";
import { RANGES } from "./apr-line-chart-model";

/** The 7D / 30D / 90D toggle of the APR chart. */
export function AprRangeButtons({ range, onSelect }: { range: AprRangeDays; onSelect: (days: AprRangeDays) => void }) {
  return (
    <div className="flex shrink-0 gap-1" role="group" aria-label="APR range">
      {RANGES.map((days) => (
        <button
          key={days}
          type="button"
          onClick={() => onSelect(days)}
          className={`rounded-lg border px-2 py-1 text-[11px] font-semibold ${
            range === days
              ? "border-white/55 bg-white/10 text-cream"
              : "border-white/12 bg-transparent text-smoke hover:border-white/20 hover:text-cream/90"
          }`}
        >
          {days}D
        </button>
      ))}
    </div>
  );
}
