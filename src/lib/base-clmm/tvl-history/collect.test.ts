import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PublicClient } from "viem";
import { BASE_POOLS } from "@sofinance/engine/protocols/base-cl";

const readPoolTvlAt = vi.fn();
vi.mock("./tvl", async (importOriginal) => ({ ...(await importOriginal<typeof import("./tvl")>()), readPoolTvlAt: (...args: unknown[]) => readPoolTvlAt(...args) }));
vi.mock("./chain", () => ({ blockAtOrBefore: async (_client: unknown, ts: number) => BigInt(ts) }));

import { collectPoints, completeDayStarts, emptyPointsFile, pointsForPool } from "./collect";
import { BACKFILL_SOURCE } from "./tvl";

const client = {} as PublicClient;
const pool = BASE_POOLS[0]!;
const reading = (tvlUsd: number) => ({ tvlUsd, blockNumber: 1n, amount0: 1, amount1: 2, anchorUsd: 3, tick: 4 });

beforeEach(() => readPoolTvlAt.mockReset());

describe("completeDayStarts", () => {
  it("lists only complete UTC days, oldest first", () => {
    const now = Date.parse("2026-12-14T15:00:00Z");
    expect(completeDayStarts(now, 3).map((t) => new Date(t * 1000).toISOString().slice(0, 10))).toEqual(["2026-12-11", "2026-12-12", "2026-12-13"]);
  });
});

describe("collectPoints", () => {
  const days = completeDayStarts(Date.parse("2026-12-14T15:00:00Z"), 2);

  it("stores failures as errors, retries only them, and exports only real points", async () => {
    readPoolTvlAt.mockResolvedValueOnce(reading(111)).mockRejectedValueOnce(new Error("rpc down\nstack"));
    const file = emptyPointsFile(0);
    await collectPoints({ client, pools: [pool], days, file, concurrency: 1 });
    expect(pointsForPool(file, pool.poolId)).toEqual([{ time: days[0], tvlUsd: 111, source: BACKFILL_SOURCE }]);
    expect(file.pools[pool.poolId.toLowerCase()]![String(days[1])]).toEqual({ error: "rpc down" });

    readPoolTvlAt.mockResolvedValueOnce(reading(222));
    await collectPoints({ client, pools: [pool], days, file, concurrency: 1 });
    expect(readPoolTvlAt).toHaveBeenCalledTimes(3);
    expect(pointsForPool(file, pool.poolId).map((p) => p.tvlUsd)).toEqual([111, 222]);
  });

  it("reads each day-end block from the end of its UTC day", async () => {
    readPoolTvlAt.mockResolvedValue(reading(5));
    const file = emptyPointsFile(0);
    await collectPoints({ client, pools: [pool], days: [days[0]!], file });
    expect(file.blocks[String(days[0])]).toBe(String(days[0]! + 86_399));
  });
});
