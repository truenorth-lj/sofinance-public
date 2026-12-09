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
  });
});
