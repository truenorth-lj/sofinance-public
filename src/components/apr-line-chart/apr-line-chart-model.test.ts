import { describe, expect, it } from "vitest";
import {
  CHART_PAD,
  CHART_WIDTH,
  axisLabelStep,
  formatAxisDate,
  hasLongHistory,
  hoverAt,
  rangeSeries,
  tooltipOffset,
  xAt,
  yAt,
  type AprChartSeries,
} from "./apr-line-chart-model";

const END = 1_791_504_000;
const series = (days: number[]): AprChartSeries[] => [
  { id: "pool", label: "Pool", stroke: "#fff", points: days.map((d) => ({ time: END - d * 86_400, value: 5 })) },
];

describe("APR line chart model", () => {
  it("labels the x axis with month-day and picks the label step by range", () => {
    expect(formatAxisDate(END, 30)).toBe(new Date(END * 1000).toISOString().slice(5, 10));
    expect([7, 30, 90].map((r) => axisLabelStep(r as 7 | 30 | 90))).toEqual([1, 5, 15]);
  });

  it("knows when the history is long enough for 90D", () => {
    expect(hasLongHistory([], END)).toBe(false);
    expect(hasLongHistory(series([5, 3]), END)).toBe(false);
    expect(hasLongHistory(series([40, 3]), END)).toBe(true);
    expect(hasLongHistory([{ id: "a", label: "A", stroke: "#fff", points: [{ time: END - 90 * 86_400, value: null }] }], END)).toBe(false);
  });

  it("lays each series out on the calendar of the range, with null for gaps", () => {
    const ranged = rangeSeries(series([2]), END, 7);
    expect(ranged).toHaveLength(1);
    expect(ranged[0]?.values).toHaveLength(7);
    expect(ranged[0]?.values.filter((p) => p.value !== null)).toHaveLength(1);
  });

  it("maps days and values onto the plot box", () => {
    expect(xAt(0, 1)).toBe(CHART_PAD.l + (CHART_WIDTH - CHART_PAD.l - CHART_PAD.r) / 2);
    expect(xAt(0, 5)).toBe(CHART_PAD.l);
    expect(xAt(4, 5)).toBe(CHART_WIDTH - CHART_PAD.r);
    expect(yAt(0, 10)).toBeGreaterThan(yAt(10, 10));
    expect(yAt(10, 10)).toBe(CHART_PAD.t);
  });

  it("finds the day under the pointer and clamps it to the axis", () => {
    const box = { left: 100, top: 50, width: CHART_WIDTH };
    expect(hoverAt({ clientX: 100, clientY: 70 }, box, 0)).toBeNull();
    expect(hoverAt({ clientX: 100, clientY: 70 }, box, 10)).toEqual({ index: 0, x: 0, y: 20 });
    expect(hoverAt({ clientX: 100 + CHART_WIDTH, clientY: 50 }, box, 10)).toEqual({ index: 9, x: CHART_WIDTH, y: 0 });
  });

  it("keeps the tooltip beside the pointer inside the card", () => {
    expect(tooltipOffset({ index: 0, x: 10, y: 100 })).toEqual({ left: 22, top: 52 });
    expect(tooltipOffset({ index: 0, x: 600, y: 10 })).toEqual({ left: 280, top: 8 });
  });
});
