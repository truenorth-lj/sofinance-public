/**
 * Collect day-end TVL points for the Base pools into one resumable file. RPC only: no database, no app config.
 * A point that failed to read is stored as an error and read again on the next run; it is never filled from a neighbour.
 */
import type { PublicClient } from "viem";
import type { BasePool } from "@sofinance/engine/protocols/base-cl";
import type { BackfilledTvl } from "../days";
import { blockAtOrBefore } from "./chain";
import { BACKFILL_SOURCE, readPoolTvlAt } from "./tvl";

export const SECONDS_PER_DAY = 86_400;

export type StoredPoint = { tvlUsd: number; blockNumber: string; amount0: number; amount1: number; anchorUsd: number; tick: number };
export type PointOrError = StoredPoint | { error: string };

export type PointsFile = {
  version: 1;
  source: string;
  generatedAt: string;
  /** Day start (unix seconds, UTC) -> the last block at or before that day's 23:59:59 UTC. */
  blocks: Record<string, string>;
  /** Lower-case pool id -> day start -> point. */
  pools: Record<string, Record<string, PointOrError>>;
};

export function emptyPointsFile(nowMs: number): PointsFile {
  return { version: 1, source: BACKFILL_SOURCE, generatedAt: new Date(nowMs).toISOString(), blocks: {}, pools: {} };
}

/** The `count` complete UTC days before the day of `nowMs`, oldest first (day start, unix seconds). */
export function completeDayStarts(nowMs: number, count: number): number[] {
  const today = Math.floor(nowMs / 1000 / SECONDS_PER_DAY) * SECONDS_PER_DAY;
  return Array.from({ length: count }, (_, index) => today - (count - index) * SECONDS_PER_DAY);
}

export const isStoredPoint = (value: PointOrError | undefined): value is StoredPoint => !!value && "tvlUsd" in value;

export type CollectOptions = {
  client: PublicClient;
  pools: readonly BasePool[];
  days: readonly number[];
  file: PointsFile;
  concurrency?: number;
  /** Called after every finished read so the caller can persist the file. */
  onProgress?: (done: number, total: number, label: string) => void | Promise<void>;
};

export async function collectPoints(options: CollectOptions): Promise<PointsFile> {
  const { client, file } = options;
  for (const day of options.days) {
    const key = String(day);
    if (file.blocks[key]) continue;
    file.blocks[key] = String(await blockAtOrBefore(client, day + SECONDS_PER_DAY - 1));
  }
  const tasks = options.pools.flatMap((pool) => options.days.map((day) => ({ pool, day })))
    .filter(({ pool, day }) => !isStoredPoint(file.pools[pool.poolId.toLowerCase()]?.[String(day)]));
  let next = 0;
  let done = 0;
  const worker = async () => {
    for (;;) {
      const task = tasks[next++];
      if (!task) return;
      const poolKey = task.pool.poolId.toLowerCase();
      const dayKey = String(task.day);
      const bucket = (file.pools[poolKey] ??= {});
      try {
        const reading = await readPoolTvlAt(client, task.pool, BigInt(file.blocks[dayKey]!));
        bucket[dayKey] = {
          tvlUsd: reading.tvlUsd, blockNumber: String(reading.blockNumber), amount0: reading.amount0, amount1: reading.amount1,
          anchorUsd: reading.anchorUsd, tick: reading.tick,
        };
      } catch (error) {
        bucket[dayKey] = { error: error instanceof Error ? error.message.split("\n")[0]!.slice(0, 200) : "read failed" };
      }
      done += 1;
      await options.onProgress?.(done, tasks.length, `${task.pool.labelA}/${task.pool.labelB} ${new Date(task.day * 1000).toISOString().slice(0, 10)}`);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, options.concurrency ?? 3) }, worker));
  return file;
}

export function pointsForPool(file: PointsFile, poolId: string): BackfilledTvl[] {
  const bucket = file.pools[poolId.toLowerCase()] ?? {};
  return Object.entries(bucket)
    .filter((entry): entry is [string, StoredPoint] => isStoredPoint(entry[1]))
    .map(([day, point]) => ({ time: Number(day), tvlUsd: point.tvlUsd, source: file.source }))
    .sort((left, right) => left.time - right.time);
}
