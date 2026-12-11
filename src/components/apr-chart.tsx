"use client";

import { AprChartLegend } from "./apr-line-chart/apr-chart-legend";
import { AprChartSvg } from "./apr-line-chart/apr-chart-svg";
import { AprChartTooltip } from "./apr-line-chart/apr-chart-tooltip";
import { AprRangeButtons } from "./apr-line-chart/apr-range-buttons";
import type { AprChartSeries } from "./apr-line-chart/apr-line-chart-model";
import { useAprLineChart } from "./apr-line-chart/use-apr-line-chart";

export type { AprChartSeries };

export function AprLineChart({
  title,
  subtitle,
  series,
  nowSeconds,
  emptyLabel = "No daily points in this range.",
}: {
  title: string;
  subtitle: string;
  series: AprChartSeries[];
  nowSeconds: number;
  emptyLabel?: string;
}) {
  const { range, selectRange, hover, setHover, ranged, axis, hasData, yMax, hoverPoint, has90 } = useAprLineChart(series, nowSeconds);

  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-cream">{title}</h3>
          <p className="mt-1 max-w-2xl text-[11px] leading-5 text-smoke">{subtitle}</p>
        </div>
        <AprRangeButtons range={range} onSelect={selectRange} />
      </div>

      {!hasData ? (
        <p className="mt-6 text-xs text-smoke">{emptyLabel}</p>
      ) : (
        <div className="relative mt-3">
          <AprChartSvg
            title={title}
            ranged={ranged}
            axis={axis}
            range={range}
            yMax={yMax}
            hover={hover}
            hoverPoint={hoverPoint}
            onHover={setHover}
          />
          {hover && hoverPoint && <AprChartTooltip hover={hover} hoverPoint={hoverPoint} ranged={ranged} />}
        </div>
      )}

      <AprChartLegend ranged={ranged} range={range} has90={has90} />
    </div>
  );
}
