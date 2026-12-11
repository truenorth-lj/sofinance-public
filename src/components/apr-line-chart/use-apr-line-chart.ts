import { useMemo, useState } from "react";
import { lastCompleteUtcDayStart, maxFinite, type AprRangeDays } from "@/lib/apr-series";
import { hasLongHistory, rangeSeries, type AprChartSeries, type ChartHover } from "./apr-line-chart-model";

/** State of the APR line chart: the selected range and hover, and the series laid out on that range's calendar. */
export function useAprLineChart(series: AprChartSeries[], nowSeconds: number) {
  const seriesEnd = lastCompleteUtcDayStart(nowSeconds);

  const has90 = useMemo(() => hasLongHistory(series, seriesEnd), [series, seriesEnd]);

  const [range, setRange] = useState<AprRangeDays>(30);
  const [hover, setHover] = useState<ChartHover | null>(null);

  const ranged = useMemo(() => rangeSeries(series, seriesEnd, range), [range, series, seriesEnd]);

  const axis = ranged[0]?.values ?? [];
  const allValues = ranged.flatMap((item) => item.values.map((p) => p.value));
  const hasData = allValues.some((value) => value !== null);
  const yMax = Math.max(maxFinite(allValues) * 1.1, 1);
  const hoverPoint = hover ? axis[hover.index] : null;

  const selectRange = (days: AprRangeDays) => {
    setRange(days);
    setHover(null);
  };

  return { range, selectRange, hover, setHover, ranged, axis, hasData, yMax, hoverPoint, has90 };
}
