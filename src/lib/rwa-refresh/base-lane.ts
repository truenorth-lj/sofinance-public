import "server-only";

import { BASE_POOLS, type BasePool } from "@sofinance/engine/protocols/base-cl";
import type { ThrottleGate } from "@/lib/range-apr/throttle-gate";
import { refreshBasePoolApr, type BaseAprRefresh } from "@/lib/base-clmm/apr-refresh";
import { readBasePoolApr } from "@/lib/base-clmm/apr-store";
import { logBaseAprStoreFailure, logBasePoolApr, redactBaseAprText, type BaseAprLogLine } from "@/lib/base-clmm/apr-log";
import type { Lease, RwaStore } from "@/lib/rwa-store-types";
import { CRON_GECKO_SPACING_MS } from "@/lib/pool-metrics/gecko";
import { APR_SAVE_RESERVE_MS, orderAprQueue } from "./queue-policy";

/**
 * Pools refreshed before the shared Solana/RHC queue, every run.
 * One pool is two GeckoTerminal calls (the nine-pool multi, then that pool's daily candles).
 * Two calls leave the shared queue 10 candle slots, which still refreshes every Solana/RHC pool inside 24 h
 * when one run is lost (see the coverage model in rwa-refresh.test.ts). The other eight wait, oldest first.
 */
export const BASE_APR_POOLS_PER_RUN = 1;
/**
 * Pools the Base-only job (`rwa-base-apr-refresh`) starts, then stops. The shared queue still reserves
 * {@link BASE_APR_POOLS_PER_RUN} and does not use this cap.
 * Three pools times six runs a day (every 4 h) refreshes each of the nine pools every 12 h.
 */
export const BASE_APR_ONLY_POOLS_PER_RUN = 3;
/** Every catalog pool. The catch-up pass asks for this many; the time guard is what stops it. */
export const BASE_APR_CATALOG_SIZE = BASE_POOLS.length;
/** GeckoTerminal calls reserved for {@link BASE_APR_POOLS_PER_RUN}. The catch-up pass only uses time the shared queue did not. */
export const BASE_APR_GECKO_CALLS_PER_RUN = 2;
/** Multi + daily candles at the cron spacing, plus the Base slot0 read and the save. */
export const BASE_APR_POOL_MAX_MS = BASE_APR_GECKO_CALLS_PER_RUN * CRON_GECKO_SPACING_MS + 8_000;

export type BaseAprStop = "time" | "throttled" | "aborted" | null;

export type BaseAprLaneStats = {
  pools: number;
  selected: number;
  done: number;
  deferred: number;
  failed: number;
  stoppedBy: BaseAprStop;
};

type Classified = BaseAprLogLine & { poolId: string };

export type BaseAprLaneResult = {
  classified: Classified[];
  issues: string[];
  processed: number;
  stoppedBy: BaseAprStop;
};

type LaneInput = {
  store: RwaStore;
  lease: Lease;
  fetcher: typeof fetch;
  clock: () => number;
  signal: AbortSignal;
  gate: ThrottleGate;
  jobDeadline: number;
  /** How many pools this pass may start. */
  limit: number;
  /** Pool ids a previous pass already classified. */
  skip?: ReadonlySet<string>;
};

/**
 * Refresh the oldest Base pools that still fit in `jobDeadline`.
 * A pass that stops marks every pool it did not start as deferred with that reason.
 * Pools past `limit` stay unclassified so a later pass can take them.
 */
export async function refreshBaseAprLane(input: LaneInput): Promise<BaseAprLaneResult> {
  const { clock, signal, gate, jobDeadline } = input;
  const savedAt = new Map<string, string | null>();
  for (const pool of BASE_POOLS) {
    if (input.skip?.has(pool.poolId)) continue;
    savedAt.set(pool.poolId, await savedFetchedAt(pool.poolId));
  }
  const ordered = orderAprQueue(BASE_POOLS.filter((pool) => savedAt.has(pool.poolId)).map((pool) => ({
    poolId: pool.poolId, refreshedAt: savedAt.get(pool.poolId) ?? null, pool,
  })));
  const classified: Classified[] = [];
  const issues: string[] = [];
  let processed = 0;
  let stoppedBy: BaseAprStop = null;
  let started = 0;
  for (const item of ordered) {
    if (started >= input.limit) break;
    const stop = stopReason(signal, gate, jobDeadline, clock);
    if (stop) { stoppedBy = stop; break; }
    started += 1;
    await input.store.request({ op: "renew", lease: input.lease });
    const result = await refreshBasePoolApr(item.pool, clock(), input.fetcher, { gate, signal });
    if (signal.aborted && result.outcome !== "fresh") {
      classified.push(defer(item.pool, "aborted"));
      stoppedBy = "aborted";
      break;
    }
    const line = classify(item.pool, result);
    classified.push(line);
    if (line.status === "ok") processed += 1;
    if (line.status === "failed") issues.push(`${line.pair}: ${line.reason ?? "live pool data unavailable"}`);
    if (result.outcome === "throttled") { stoppedBy = "throttled"; break; }
  }
  if (stoppedBy) {
    const done = new Set(classified.map((line) => line.poolId));
    for (const item of ordered) {
      if (done.has(item.poolId)) continue;
      classified.push(defer(item.pool, stoppedBy));
    }
  }
  return { classified, issues, processed, stoppedBy };
}

/**
 * One Base-only cron pass: the oldest {@link BASE_APR_ONLY_POOLS_PER_RUN} pools, then stop.
 * Same path as the shared run's Base lane: renew the lease before each pool, wait on the cron
 * GeckoTerminal gate, and `refreshBasePoolApr` (the 30-minute multi-pool cache, that pool's daily
 * candles, then the save). Pools past the cap stay for the next run. Does not touch Solana or RHC.
 */
export async function refreshBaseOnlyPass(input: Omit<LaneInput, "limit" | "skip">): Promise<{
  processed: number;
  issues: string[];
  baseQueue: BaseAprLaneStats;
}> {
  const pass = await refreshBaseAprLane({ ...input, limit: BASE_APR_ONLY_POOLS_PER_RUN });
  return { processed: pass.processed, issues: pass.issues, baseQueue: logBaseAprPass(pass.classified) };
}

/** Log every catalog pool once. Pools no pass classified are waiting for a later run. */
export function logBaseAprPass(classified: readonly Classified[]): BaseAprLaneStats {
  const byId = new Map(classified.map((line) => [line.poolId, line]));
  let done = 0, deferred = 0, failed = 0;
  let stoppedBy: BaseAprStop = null;
  for (const pool of BASE_POOLS) {
    const line = byId.get(pool.poolId) ?? defer(pool, "rotation");
    if (line.status === "ok") done += 1;
    else if (line.status === "failed") failed += 1;
    else deferred += 1;
    if (line.reason === "time" || line.reason === "throttled" || line.reason === "aborted") stoppedBy = line.reason;
    logBasePoolApr({ venue: line.venue, pair: line.pair, status: line.status, reason: line.reason });
  }
  return { pools: BASE_POOLS.length, selected: done + failed, done, deferred, failed, stoppedBy };
}

function stopReason(signal: AbortSignal, gate: ThrottleGate, jobDeadline: number, clock: () => number): Exclude<BaseAprStop, null> | null {
  if (signal.aborted) return "aborted";
  if (gate.hit429) return "throttled";
  if (jobDeadline - clock() < BASE_APR_POOL_MAX_MS + APR_SAVE_RESERVE_MS) return "time";
  return null;
}

function classify(pool: BasePool, result: BaseAprRefresh): Classified {
  if (result.outcome === "fresh") return { poolId: pool.poolId, venue: pool.venue, pair: pairOf(pool), status: "ok", reason: null };
  if (result.outcome === "throttled") return defer(pool, "throttled");
  const prefix = `${pairOf(pool)}: `;
  const issue = result.issue?.startsWith(prefix) ? result.issue.slice(prefix.length) : result.issue;
  const reason = redactBaseAprText(issue || "live pool data unavailable") || "live pool data unavailable";
  return { poolId: pool.poolId, venue: pool.venue, pair: pairOf(pool), status: "failed", reason };
}

function defer(pool: BasePool, reason: string): Classified {
  return { poolId: pool.poolId, venue: pool.venue, pair: pairOf(pool), status: "deferred", reason };
}

function pairOf(pool: BasePool): string {
  return `${pool.labelA}/${pool.labelB}`;
}

async function savedFetchedAt(poolId: string): Promise<string | null> {
  try {
    return (await readBasePoolApr(poolId))?.fetchedAt ?? null;
  } catch (error) {
    logBaseAprStoreFailure("read", error);
    return null;
  }
}
