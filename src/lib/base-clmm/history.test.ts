import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { basePoolById } from "@sofinance/engine/protocols/base-cl";
import { MIN_HISTORY_HOURS } from "@/lib/range-apr/historical-coverage";
import { centerTickFromCloses } from "./history";

const pool = basePoolById("0xd56da2b74ba826f19015e6b7dd9dae1903e85da1")!;
const now = 1_700_000_000;

describe("centerTickFromCloses", () => {
  it("centers the range on the 30-day median close instead of the live tick", () => {
    const closes = Array.from({ length: MIN_HISTORY_HOURS }, (_, index) => ({
      time: now - (MIN_HISTORY_HOURS - index) * 3_600,
      close: 1,
    }));
    const tick = centerTickFromCloses(pool, pool.tickCurrent, closes, now);
    expect(pool.tickCurrent).not.toBe(0);
    expect(tick).toBe(0);
  });

  it("keeps the live tick when the median is outside the pool's price", () => {
    const closes = Array.from({ length: MIN_HISTORY_HOURS }, (_, index) => ({
      time: now - (MIN_HISTORY_HOURS - index) * 3_600,
      close: 1_000,
    }));
    expect(centerTickFromCloses(pool, pool.tickCurrent, closes, now)).toBe(pool.tickCurrent);
  });

  it("keeps the live tick when there are not enough hourly closes", () => {
    const closes = [{ time: now - 3_600, close: 1 }];
    expect(centerTickFromCloses(pool, pool.tickCurrent, closes, now)).toBe(pool.tickCurrent);
  });
});
