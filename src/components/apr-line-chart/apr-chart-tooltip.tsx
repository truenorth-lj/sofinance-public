import { formatAprPct } from "@/lib/apr-series";
import { tooltipOffset, type ChartHover, type ChartPoint, type RangedSeries } from "./apr-line-chart-model";

/** Hover card: the day and each series' APR on it. */
export function AprChartTooltip({
  hover,
  hoverPoint,
  ranged,
}: {
  hover: ChartHover;
  hoverPoint: ChartPoint;
  ranged: RangedSeries[];
}) {
  return (
    <div
      className="pointer-events-none absolute z-10 min-w-[140px] rounded-lg border border-white/20 bg-char px-2 py-1.5 text-[11px] text-cream/90 shadow-lg"
      style={tooltipOffset(hover)}
    >
      <div className="font-semibold text-cream">{hoverPoint.date}</div>
      {ranged.map((item) => {
        const point = item.values[hover.index];
        return (
          <div key={item.id} className="mt-0.5 text-smoke">
            {item.label}:{" "}
            <span className="text-cream/90">
              {point?.value === null || point?.value === undefined ? "—" : formatAprPct(point.value)}
            </span>
          </div>
        );
      })}
    </div>
  );
}
