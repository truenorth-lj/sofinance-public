import "@/lib/engine-host";
import "server-only";
import type { PublicClient } from "viem";
import { getRwaConfig } from "../config/rwa-env";
import type { ThrottleGate } from "../range-apr/throttle-gate";
import { createCronGeckoGate } from "../pool-metrics/gecko";
import { isLeaseLost } from "../observed-error";
import { errorForMonitoring, publicIssue } from "../refresh-monitoring";
import { captureApiRouteError } from "../sentry/capture";
import { getRwaStore } from "../rwa-store";
import type { DailyTvlStats, DexId } from "@/lib/dex";
import { poolSourceFor, readCronTokenIcons } from "@/lib/dex";
import type { RwaPairRow } from "../rwa-pairs";
import {
  type DiscoveryWrite,
  type JobName,
  type Lease,
  type RwaStore,
} from "../rwa-store-types";
import type { AprQueueStats } from "./apr-queue";
import type { BaseAprLaneStats } from "./base-lane";
import { refreshAprPools } from "./apr-queue";
import { refreshBaseOnlyPass } from "./base-lane";
import { poolCronFeeds, publishPoolCron, type PoolCronDiscoveryResult, type PoolCronLaneStats } from "@/lib/dex";
import type { RhcAprRunStats, RhcDiscoveryResult } from "./rhc-lane";
import { discoverRhcLane } from "./rhc-lane";

export type Options = {
  store?: RwaStore;
  force?: boolean;
  fetcher?: typeof fetch;
  clock?: () => number;
  /** Robinhood Chain state client for the registry discovery (tests). */
  rhcClient?: PublicClient;
  /** Absolute time (ms, `clock`) by which the whole invocation must be done (the route's `maxDuration`). */
  deadlineMs?: number;
  /** The run's shared GeckoTerminal gate (tests pass one with a fake clock). */
  geckoGate?: ThrottleGate;
  /** The registry's pool-cron feeds (Meteora scan, Orca allowlist) and their APR handling: test override (default on). */
  meteoraScan?: boolean;
  /** Per-pool limit of the Meteora APR lane (tests); default `METEORA_APR_POOL_TIMEOUT_MS`. */
  meteoraPoolTimeoutMs?: number;
};

/**
 * Vercel `maxDuration` of `/api/internal/rwa-refresh` (the route exports the same literal; tested). Discovery and
 * the APR job together, and the Base-only job alone, must finish inside it.
 */
const RWA_REFRESH_MAX_DURATION_MS = 300_000;
/** 20% of `maxDuration` kept free: an invocation is budgeted to 240 s. */
const RWA_REFRESH_DEADLINE_SLACK_MS = 60_000;
/** Main run (discovery + APR) and the Base-only run. A 2 h schedule offset is longer than this, so the two cannot overlap. */
export const RWA_REFRESH_INVOCATION_BUDGET_MS = RWA_REFRESH_MAX_DURATION_MS - RWA_REFRESH_DEADLINE_SLACK_MS;

type JobResult = {
  job: JobName;
  status: "skipped" | "ok" | "partial" | "error";
  processed: number;
  issues: string[];
  elapsedMs?: number;
  /** rwa-discovery: Robinhood Chain registry check (hidden candidates for review; never shown). */
  rhcDiscovery?: RhcDiscoveryResult | { error: string };
  /** rwa-apr-refresh: what the RHC pools did with price histories this run. */
  rhc?: RhcAprRunStats;
  /** rwa-apr-refresh: the oldest-first queue (all active pools, how many this run selected / finished). */
  queue?: AprQueueStats;
  /** rwa-apr-refresh and rwa-base-apr-refresh: the nine Base pools this run. */
  baseQueue?: BaseAprLaneStats;
  /** rwa-apr-refresh: the Meteora lane. */
  meteoraQueue?: PoolCronLaneStats;
  /** rwa-apr-refresh: each DEX's daily TVL record, by DEX id (registry `recordDailyTvl`). */
  dailyTvl?: Partial<Record<DexId, DailyTvlStats>>;
  /** rwa-discovery: the Meteora DLMM scan (same value as `poolFeeds["meteora-dlmm"]`; kept for existing readers). */
  meteora?: PoolCronDiscoveryResult | { error: string };
  /** rwa-discovery: each registry pool-cron feed published after Raydium's (Meteora, Orca), by DEX id. */
  poolFeeds?: Partial<Record<DexId, PoolCronDiscoveryResult | { error: string }>>;
};

export async function runJob(job: JobName, options: Options): Promise<JobResult> {
  const store = options.store ?? getRwaStore(),
    config = getRwaConfig(),
    clock = options.clock ?? Date.now;
  const lease = await store.request({
    op: "claim",
    job,
    force: !!options.force,
  });
  if (!lease) return { job, status: "skipped", processed: 0, issues: [] };
  const startedAt = clock();
  // Discovery uses the shorter timeout. Both APR jobs use `aprJobTimeoutMs`: three Base pools do not fit in 90 s.
  // Clamped so the invocation ends inside the route's maxDuration.
  const jobBudgetMs = job === "rwa-discovery" ? config.jobTimeoutMs : config.aprJobTimeoutMs;
  const timeoutMs = Math.max(1_000, Math.min(jobBudgetMs,
    (options.deadlineMs ?? Number.POSITIVE_INFINITY) - startedAt));
  const jobDeadline = startedAt + timeoutMs;
  const signal = AbortSignal.timeout(timeoutMs),
    issues: string[] = [];
  let processed = 0,
    status: "ok" | "partial" | "error" = "ok",
    rhcDiscovery: JobResult["rhcDiscovery"],
    poolFeeds: JobResult["poolFeeds"],
    rhcStats: RhcAprRunStats | undefined,
    queue: AprQueueStats | undefined,
    baseQueue: BaseAprLaneStats | undefined,
    meteoraQueue: PoolCronLaneStats | undefined,
    dailyTvl: Partial<Record<DexId, DailyTvlStats>> | undefined,
    // Counted in `consecutive_failures` (and keeps `last_success_at`). The APR job counts only a GeckoTerminal 429 or
    // an error (a failed step, a pool error, or more than half of the finished pools degraded); a run that only ran out of its time budget, or saved
    // stale estimates from saved price history, is not a failure.
    failure = false;
  try {
    if (job === "rwa-discovery") {
      // Raydium first (the feed the site lists today), then Meteora into its own feed (SCAN_DESIGN.md §3).
      const scanOptions = {
        minTvl: 0,
        maxPages: config.maxPages,
        sortBy: "estimatedFeeApr" as const,
        fetcher: options.fetcher,
        signal,
      };
      const source = await poolSourceFor("raydium-clmm");
      if (!source) throw new Error("Primary discovery source is not registered");
      const result = await source.discover(scanOptions);
      signal.throwIfAborted();
      if (!result.discovery)
        throw new Error("Discovery coverage metadata missing");
      const data: DiscoveryWrite = { result, ...result.discovery };
      await store.request({ op: "publishDiscovery", lease, data });
      processed = result.pairs.length;
      // Registry pool-cron feeds (Meteora DLMM, Orca): each its own feed and generation, after Raydium's publish, so
      // one failing keeps its last generation and never touches another. Reported as an issue, not a job failure.
      if (options.meteoraScan ?? true) {
        poolFeeds = {};
        for (const feed of poolCronFeeds()) {
          const outcome = await publishPoolCron(feed.id, { store, lease, seedPairs: result.pairs, fetcher: options.fetcher, signal })
            .catch((error) => ({ error: publicIssue(error, `${feed.displayName} scan failed`, 200) }));
          poolFeeds[feed.id] = outcome;
          if ("error" in outcome) { issues.push(`${feed.displayName}: ${outcome.error}`); status = "partial"; }
        }
      }
      // Best effort: a missing table or an indexer outage leaves the snapshot published and the old icons in place.
      await refreshTokenIcons(store, lease, result.pairs, options.fetcher, signal).catch(() => {
        issues.push("Token icons not saved");
      });
      // Best effort, state reads only (one multicall): reported here and to Sentry, never published.
      rhcDiscovery = await discoverRhcLane(options.rhcClient);
    } else if (job === "rwa-base-apr-refresh") {
      // Base lane only. No discovery, no Solana/RHC queue, no Meteora lane.
      const gate = options.geckoGate ?? createCronGeckoGate();
      const result = await refreshBaseOnlyPass({
        store, lease, fetcher: options.fetcher ?? fetch, clock, signal, gate, jobDeadline,
      });
      processed = result.processed;
      issues.push(...result.issues);
      baseQueue = result.baseQueue;
      if (issues.length) status = "partial";
    } else {
      const result = await refreshAprPools({ store, lease, options, signal, clock, jobDeadline });
      processed = result.processed;
      issues.push(...result.issues);
      rhcStats = result.rhcStats;
      queue = result.queue;
      baseQueue = result.baseQueue;
      meteoraQueue = result.meteoraQueue;
      dailyTvl = result.dailyTvl;
      failure = result.failed;
      if (issues.length) status = "partial";
    }
    // Discovery fails only when the Raydium scan or publish threw (the catch below); a pool-cron feed issue leaves it "partial".
  } catch (error) {
    status = "error";
    failure = true;
    issues.push(publicIssue(error, "Refresh failed"));
    reportRefreshFailure(error, job, "Refresh failed");
  }
  try {
    await store.request({
      op: "finish",
      lease,
      processed,
      outcome: status,
      failure,
      issues: issues.slice(0, 20),
    });
  } catch (error) {
    status = "error";
    const leaseLost = isLeaseLost(error);
    const fallback = leaseLost ? "Job lease was lost before completion" : "Job could not be finished";
    issues.push(leaseLost ? fallback : publicIssue(error, fallback));
    reportRefreshFailure(error, job, fallback);
  }
  return {
    job, status, processed, issues: issues.slice(0, 20), elapsedMs: clock() - startedAt,
    ...(rhcDiscovery ? { rhcDiscovery } : {}), ...(poolFeeds?.["meteora-dlmm"] ? { meteora: poolFeeds["meteora-dlmm"] } : {}),
    ...(poolFeeds ? { poolFeeds } : {}), ...(rhcStats ? { rhc: rhcStats } : {}), ...(queue ? { queue } : {}),
    ...(baseQueue ? { baseQueue } : {}), ...(meteoraQueue ? { meteoraQueue } : {}),
    ...(dailyTvl ? { dailyTvl } : {}),
  };
}


function reportRefreshFailure(error: unknown, job: JobName, fallback: string) {
  try {
    captureApiRouteError(errorForMonitoring(error, fallback), {
      route: "/api/internal/rwa-refresh",
      fallback,
      status: 503,
      job,
    });
  } catch {
    // Monitoring must never fail the refresh.
  }
}

export async function refreshRwaSnapshots(options: Options = {}) {
  const clock = options.clock ?? Date.now;
  const deadlineMs = options.deadlineMs ?? clock() + RWA_REFRESH_INVOCATION_BUDGET_MS;
  // One GeckoTerminal gate for the whole invocation: the discovery job's icon pass and the APR queue share its
  // spacing, and a 429 in either ends the GeckoTerminal work of the run.
  const geckoGate = options.geckoGate ?? createCronGeckoGate();
  // A complete newly published generation is available before APR enumerates its pools.
  const discovery = await runJob("rwa-discovery", { ...options, deadlineMs, geckoGate });
  const apr = await runJob("rwa-apr-refresh", { ...options, deadlineMs, geckoGate });
  return { discovery, apr };
}

/**
 * Base-only cron. Claims `rwa-base-apr-refresh` (its own lease, not `rwa-apr-refresh`) and refreshes the
 * oldest Base pools up to the Base-only cap. Does not run discovery or the Solana/RHC queue.
 */
export async function refreshBaseAprOnly(options: Options = {}) {
  const clock = options.clock ?? Date.now;
  const deadlineMs = options.deadlineMs ?? clock() + RWA_REFRESH_INVOCATION_BUDGET_MS;
  const geckoGate = options.geckoGate ?? createCronGeckoGate();
  const baseApr = await runJob("rwa-base-apr-refresh", { ...options, deadlineMs, geckoGate });
  return { baseApr };
}

/**
 * Token icon pass, run inside the rwa-discovery job after the pool scan: Solana pool tokens (Jupiter → Raydium →
 * manual) and the allowlisted Robinhood Chain pool tokens (DexScreener only: no GeckoTerminal call in the cron, and
 * no manual rows, so a token DexScreener does not list keeps its saved icon; reads still fall back to the manual
 * list). Writes are upserts of the found rows only; nothing is deleted. Only links that pass `ICON_HOSTS` are written.
 */

export async function refreshTokenIcons(store: RwaStore, lease: Lease, pairs: readonly Pick<RwaPairRow, "mintA" | "mintB">[],
  fetcher: typeof fetch | undefined, signal: AbortSignal) {
  const authority = { ...lease };
  const input = { mints: pairs.flatMap((pair) => [pair.mintA, pair.mintB]), fetcher, signal };
  const solana = await readCronTokenIcons("raydium-clmm", input);
  const rhc = await readCronTokenIcons("uniswap-v4-rhc", input);
  signal.throwIfAborted();
  await store.request({ op: "renew", lease: authority });
  return store.request({ op: "saveTokenIcons", lease: authority, data: [...solana, ...rhc] });
}

