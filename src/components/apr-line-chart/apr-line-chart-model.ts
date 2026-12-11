import { calendarizeValues, type AprRangeDays } from "@/lib/apr-series";

export type AprChartSeries = {
  id: string;
  label: string;
  points: Array<{ time: number; date?: string; value: number | null }>;
  stroke: string;
  fillDots?: boolean;
};

/** One calendar day of a series: its UTC date and APR (null for a gap). */
export type ChartPoint = ReturnType<typeof calendarizeValues>[number];

/** A series laid out on the calendar of the selected range (one value per UTC day, null for gaps). */
export type RangedSeries = AprChartSeries & { values: ChartPoint[] };

/** The point under the pointer: its day index and the pointer position inside the chart box. */
export type ChartHover = { index: number; x: number; y: number };

export const RANGES: AprRangeDays[] = [7, 30, 90];

export const CHART_WIDTH = 640;
export const CHART_HEIGHT = 220;
export const CHART_PAD = { l: 44, r: 12, t: 16, b: 28 };
const INNER_WIDTH = CHART_WIDTH - CHART_PAD.l - CHART_PAD.r;
const INNER_HEIGHT = CHART_HEIGHT - CHART_PAD.t - CHART_PAD.b;

export function formatAxisDate(time: number, range: AprRangeDays) {
  const iso = new Date(time * 1000).toISOString().slice(0, 10);
  if (range === 7) return iso.slice(5);
  return iso.slice(5);
}

/** True when the plotted history spans at least 30 days before the last complete day (so 90D is not mostly gaps). */
export function hasLongHistory(series: readonly AprChartSeries[], seriesEnd: number): boolean {
  const times = series.flatMap((item) => item.points.filter((p) => p.value !== null).map((p) => p.time));
  if (times.length === 0) return false;
  const min = Math.min(...times);
  const spanDays = (seriesEnd - min) / 86_400;
  return spanDays >= 30;
}

export function rangeSeries(series: readonly AprChartSeries[], seriesEnd: number, range: AprRangeDays): RangedSeries[] {
  return series.map((item) => {
    const known = new Map<number, number | null>();
    for (const point of item.points) known.set(point.time, point.value);
    return { ...item, values: calendarizeValues(known, seriesEnd, range) };
  });
}

export function xAt(index: number, count: number) {
  return CHART_PAD.l + (count <= 1 ? INNER_WIDTH / 2 : (index / (count - 1)) * INNER_WIDTH);
}

export function yAt(value: number, yMax: number) {
  return CHART_PAD.t + (1 - value / yMax) * INNER_HEIGHT;
}

/** Every how many days the x axis gets a date label (the last day is always labelled). */
export function axisLabelStep(range: AprRangeDays): number {
  return range === 7 ? 1 : range === 30 ? 5 : 15;
}

/** The hover state for a pointer at (clientX, clientY) over the chart box, or null when there is no axis. */
export function hoverAt(
  pointer: { clientX: number; clientY: number },
  box: { left: number; top: number; width: number },
  axisLength: number,
): ChartHover | null {
  const x = ((pointer.clientX - box.left) / box.width) * CHART_WIDTH;
  if (axisLength === 0) return null;
  const index = Math.min(
    axisLength - 1,
    Math.max(0, Math.round(((x - CHART_PAD.l) / INNER_WIDTH) * (axisLength - 1))),
  );
  return { index, x: pointer.clientX - box.left, y: pointer.clientY - box.top };
}

/** Where the tooltip sits relative to the chart box for a hover. */
export function tooltipOffset(hover: ChartHover): { left: number; top: number } {
  return { left: Math.min(hover.x + 12, 280), top: Math.max(8, hover.y - 48) };
}
