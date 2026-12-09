import { describe, expect, it } from "vitest";
import { classifyHours, isRegularSessionHour } from "./market-hours";

/** A New York wall time as a unix second. December is UTC-5; July is UTC-4. */
function at(year: number, month: number, day: number, hour: number, minute: number, utcOffsetHours: number): number {
  return Date.UTC(year, month - 1, day, hour - utcOffsetHours, minute) / 1000;
}

describe("US session hours", () => {
  it("keeps weekday regular hours and drops nights, weekends and full holidays", () => {
    expect(isRegularSessionHour(at(2026, 12, 9, 15, 0, -5))).toBe(true);
    expect(isRegularSessionHour(at(2026, 12, 9, 9, 0, -5))).toBe(false);
    expect(isRegularSessionHour(at(2026, 12, 9, 16, 0, -5))).toBe(false);
    expect(isRegularSessionHour(at(2026, 12, 12, 15, 0, -5))).toBe(false);
    expect(isRegularSessionHour(at(2026, 1, 1, 15, 0, -5))).toBe(false);
    expect(isRegularSessionHour(at(2026, 1, 19, 15, 0, -5))).toBe(false);
    expect(isRegularSessionHour(at(2026, 7, 3, 15, 0, -4))).toBe(false);
    expect(isRegularSessionHour(at(2026, 12, 25, 15, 0, -5))).toBe(false);
  });

  it("closes early on Black Friday, July 3 and Christmas Eve, and observes New Year's when Jan 1 is a Saturday", () => {
    expect(isRegularSessionHour(at(2026, 11, 27, 12, 30, -5))).toBe(true);
    expect(isRegularSessionHour(at(2026, 11, 27, 13, 0, -5))).toBe(false);
    expect(isRegularSessionHour(at(2025, 7, 3, 12, 30, -4))).toBe(true);
    expect(isRegularSessionHour(at(2025, 7, 3, 13, 0, -4))).toBe(false);
    expect(isRegularSessionHour(at(2025, 12, 24, 12, 30, -5))).toBe(true);
    expect(isRegularSessionHour(at(2025, 12, 24, 13, 0, -5))).toBe(false);
    expect(isRegularSessionHour(at(2026, 7, 3, 10, 0, -4))).toBe(false);
    expect(isRegularSessionHour(at(2027, 12, 31, 15, 0, -5))).toBe(false);
    expect(isRegularSessionHour(at(2028, 1, 3, 15, 0, -5))).toBe(true);
  });

  it("flags an unchanged regular-session close as a stale NAV print and leaves off-hours alone", () => {
    const open = at(2026, 12, 9, 15, 0, -5);
    const previous = open - 3600;
    const night = at(2026, 12, 9, 20, 0, -5);
    const classified = classifyHours([
      { time: previous, close: 100 },
      { time: open, close: 100 },
      { time: open + 3600, close: 101 },
      { time: night, close: 101 },
    ]);
    expect(classified.map((hour) => hour.flag)).toEqual(["regular", "stale-nav", "off-hours", "off-hours"]);
    const first = at(2026, 12, 9, 14, 0, -5);
    const second = at(2026, 12, 9, 15, 0, -5);
    expect(classifyHours([{ time: first, close: 100.004 }, { time: second, close: 100.001 }]).map((hour) => hour.flag)).toEqual(["regular", "stale-nav"]);
    expect(classifyHours([{ time: first, close: 100 }, { time: second, close: 100.02 }]).map((hour) => hour.flag)).toEqual(["regular", "regular"]);
  });
});
