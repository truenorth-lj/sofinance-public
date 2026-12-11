import type { AprRangeDays } from "@/lib/apr-series";
import type { RangedSeries } from "./apr-line-chart-model";

/** Series swatches, plus the 90D gap note while the history is shorter than 30 days. */
export function AprChartLegend({ ranged, range, has90 }: { ranged: RangedSeries[]; range: AprRangeDays; has90: boolean }) {
  return (
    <div className="mt-3 flex flex-wrap gap-3 text-[10px] text-smoke">
      {ranged.map((item) => (
        <span key={item.id} className="inline-flex items-center gap-1.5">
          <span className="inline-block h-1.5 w-4 rounded-full" style={{ background: item.stroke }} />
          {item.label}
        </span>
      ))}
      {!has90 && range === 90 && (
        <span>90D shows gaps before Raydium 30-day TVL history.</span>
      )}
    </div>
  );
}
