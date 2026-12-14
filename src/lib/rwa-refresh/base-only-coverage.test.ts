import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { BASE_POOLS } from "@sofinance/engine/protocols/base-cl";
import { BASE_MARKET_CACHE_MS } from "@/lib/base-clmm/live";
import { CRON_GECKO_SPACING_MS } from "@/lib/pool-metrics/gecko";
import { jobNames, storeRequestSchema } from "@/lib/rwa-store-types";
import { BASE_APR_ONLY_CRON, RWA_REFRESH_CRON } from "@/lib/rwa-freshness";
import {
  BASE_APR_CATALOG_SIZE, BASE_APR_ONLY_POOLS_PER_RUN, BASE_APR_POOL_MAX_MS, BASE_APR_POOLS_PER_RUN,
} from "./base-lane";
import { RWA_REFRESH_INVOCATION_BUDGET_MS } from "./job";
import { APR_SAVE_RESERVE_MS, orderAprQueue } from "./queue-policy";

const HOUR = 3_600_000;

/** Minutes of the day a cron field fires. Same shapes as the freshness cron tests: step, range, list, star. */
function cronField(field: string, max: number): number[] {
  const out = new Set<number>();
  for (const part of field.split(",")) {
    const [range, stepText] = part.split("/");
    const step = stepText ? Number(stepText) : 1;
    const [lo, hi] = range === "*" ? [0, max - 1] : range!.includes("-") ? range!.split("-").map(Number) : [Number(range), Number(range)];
    if (![lo, hi, step].every(Number.isInteger) || step < 1) throw new Error(`unsupported cron field ${field}`);
    for (let value = lo!; value <= hi!; value += step) out.add(value);
  }
  return [...out].sort((left, right) => left - right);
}

function cronMinutes(schedule: string): number[] {
  const [minute, hour, ...rest] = schedule.trim().split(/\s+/);
  if (rest.join(" ") !== "* * *") throw new Error(`unsupported cron schedule ${schedule}`);
  return cronField(hour!, 24).flatMap((h) => cronField(minute!, 60).map((m) => h * 60 + m)).sort((left, right) => left - right);
}

function refreshGaps(loseAt: number | null): number[] {
  const pools = BASE_POOLS.map((pool) => ({ poolId: pool.poolId, refreshedAt: null as string | null }));
  const gaps: number[] = [];
  const start = Date.parse("2026-12-14T02:15:00Z");
  for (let index = 0; index < 48; index += 1) {
    if (index === loseAt) continue;
    const at = start + index * 4 * HOUR;
    for (const pool of orderAprQueue(pools).slice(0, BASE_APR_ONLY_POOLS_PER_RUN)) {
      if (pool.refreshedAt) gaps.push(at - Date.parse(pool.refreshedAt));
      pool.refreshedAt = new Date(at).toISOString();
    }
  }
  expect(pools.every((pool) => pool.refreshedAt)).toBe(true);
  return gaps;
}

describe("Base-only APR coverage", () => {
  it("refreshes every Base pool within 12h at 3 pools × 6 runs/day, and within 16h when one run is lost", () => {
    expect(BASE_POOLS).toHaveLength(9);
    expect(BASE_APR_CATALOG_SIZE).toBe(9);
    expect(BASE_APR_ONLY_POOLS_PER_RUN).toBe(3);
    expect(BASE_APR_POOLS_PER_RUN).toBe(1);
    expect(cronMinutes(BASE_APR_ONLY_CRON)).toHaveLength(6);
    expect(cronMinutes(RWA_REFRESH_CRON)).toHaveLength(6);
    const steady = refreshGaps(null);
    expect(steady.length).toBeGreaterThan(0);
    expect(Math.max(...steady)).toBe(12 * HOUR);
    expect(steady.every((gap) => gap <= 12 * HOUR)).toBe(true);
    const lost = refreshGaps(10);
    expect(Math.max(...lost)).toBe(16 * HOUR);
    expect(lost.every((gap) => gap <= 16 * HOUR)).toBe(true);
  });

  it("cannot overlap the main run at a 2h offset, and uses a different lease", () => {
    const main = cronMinutes(RWA_REFRESH_CRON);
    const base = cronMinutes(BASE_APR_ONLY_CRON);
    expect(main).toEqual([15, 4 * 60 + 15, 8 * 60 + 15, 12 * 60 + 15, 16 * 60 + 15, 20 * 60 + 15]);
    expect(base).toEqual([2 * 60 + 15, 6 * 60 + 15, 10 * 60 + 15, 14 * 60 + 15, 18 * 60 + 15, 22 * 60 + 15]);
    let minGapMin = Number.POSITIVE_INFINITY;
    for (const left of main) for (const right of base) {
      const delta = Math.abs(left - right);
      minGapMin = Math.min(minGapMin, delta, 24 * 60 - delta);
    }
    expect(minGapMin * 60_000).toBe(2 * HOUR);
    expect(RWA_REFRESH_INVOCATION_BUDGET_MS).toBe(240_000);
    expect(2 * HOUR).toBeGreaterThan(RWA_REFRESH_INVOCATION_BUDGET_MS);
    const thirdPoolStartMs = BASE_APR_ONLY_POOLS_PER_RUN * BASE_APR_POOL_MAX_MS + APR_SAVE_RESERVE_MS;
    expect(BASE_APR_POOL_MAX_MS).toBe(2 * CRON_GECKO_SPACING_MS + 8_000);
    expect(thirdPoolStartMs).toBeLessThan(RWA_REFRESH_INVOCATION_BUDGET_MS);
    expect(BASE_MARKET_CACHE_MS).toBe(30 * 60_000);
    expect(jobNames).toEqual(["rwa-discovery", "rwa-apr-refresh", "rwa-base-apr-refresh"]);
    expect(storeRequestSchema.safeParse({ op: "claim", job: "rwa-base-apr-refresh" }).success).toBe(true);
    expect(storeRequestSchema.safeParse({ op: "claim", job: "rwa-apr-refresh" }).success).toBe(true);
  });
});
