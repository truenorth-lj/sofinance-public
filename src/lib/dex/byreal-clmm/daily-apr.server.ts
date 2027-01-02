import "@/lib/engine-host";
import "server-only";

import type { Connection } from "@solana/web3.js";
import { rpcConnection } from "@sofinance/engine/rpc";
import { byrealAllowlistedPool } from "@sofinance/engine/protocols/byreal/constants";
import { lastCompleteUtcDayStart, SECONDS_PER_DAY, utcDate } from "@/lib/apr-series";
import { buildByrealDailyAprPoints, byrealDailyAprAssumptions } from "@/lib/dex/byreal-clmm/daily-apr-assumptions";
import { geckoOhlcvUrl, geckoPoolsUrl } from "@/lib/pool-metrics/gecko";
import { geckoJson, type PoolDailyAprResult } from "@/lib/pool-daily-apr";
import { parseGeckoDailyVolumes, POOL_DAILY_APR_LABEL } from "@/lib/pool-daily-apr-math";
import { lpFeeFraction } from "@/lib/range-apr/build-model";
import type { ThrottleGate } from "@/lib/range-apr/throttle-gate";
import type { SnapshotHistory } from "@/lib/rwa-store-types";
import { readByrealPool } from "./open.server";
import { byrealPoolEconomics } from "./range-apr.server";
import { byrealReadDeps, geckoPool, vaultBalances, vaultUsd } from "./pairs.server";

const DAILY_APR_DAYS = 90;
const LAST_GOOD_MAX = 64;
/** Last-good series older than this are dropped; the caller then returns a degraded empty answer. */
export const BYREAL_LAST_GOOD_MAX_MS = 48 * 3_600_000;
/** Last full (non-degraded) series per pool, used when a later fetch has neither pool data nor volume. */
const lastGood = new Map<string, { atMs: number; value: PoolDailyAprResult }>();

export function clearByrealPoolDailyAprCache() {
  lastGood.clear();
}

function rememberLastGood(poolId: string, value: PoolDailyAprResult) {
  if (value.degraded) return;
  if (lastGood.size >= LAST_GOOD_MAX && !lastGood.has(poolId)) {
    const oldest = lastGood.keys().next().value;
    if (oldest !== undefined) lastGood.delete(oldest);
  }
  lastGood.set(poolId, { atMs: Date.now(), value });
}

function lastGoodFallback(poolId: string, reason: string): PoolDailyAprResult | null {
  const previous = lastGood.get(poolId);
  if (!previous) return null;
  if (Date.now() - previous.atMs > BYREAL_LAST_GOOD_MAX_MS) {
    lastGood.delete(poolId);
    return null;
  }
  return {
    ...previous.value,
    stale: true,
    degraded: `${reason}; serving the last known series`,
  };
}

type ByrealDailyAprDeps = {
  fetcher?: typeof fetch;
  /** GeckoTerminal gate for the pool read (tests pass their own so cooldowns do not leak). */
  gate?: ThrottleGate;
  connection?: Connection;
  nowSeconds?: number;
  /** Stored daily TVL (`date` → USD) for the pool between two UTC days; a throw means "unavailable", never a failure. */
  storedTvl?: (poolId: string, from: string, to: string) => Promise<ReadonlyMap<string, number>>;
  /**
   * Saved APR-refresh history for the pool. Used only as a cold-start fallback when live volume and pool data both miss:
   * the snapshot APR is a different series, so it is named in `degraded` and never copied into daily fee-APR points.
   */
  storedHistory?: (poolId: string, from: string, to: string) => Promise<SnapshotHistory["points"]>;
};

function degradedEmptySeries(input: {
  poolId: string;
  nowSeconds: number;
  reason: string;
  historyDays: number;
}): PoolDailyAprResult {
  const historyNote = input.historyDays > 0
    ? `; ${input.historyDays} saved snapshot ${input.historyDays === 1 ? "day is" : "days are"} on file and ${input.historyDays === 1 ? "is" : "are"} not a daily fee series`
    : "";
  return {
    poolId: input.poolId,
    label: POOL_DAILY_APR_LABEL,
    assumptions: byrealDailyAprAssumptions(),
    feeRate: null,
    published: { dayFeeApr: null, weekFeeApr: null, monthFeeApr: null },
    points: [],
    sources: input.historyDays > 0 ? ["SoFinance store: saved APR-refresh snapshot history (not substituted for the daily fee series)"] : [],
    fetchedAt: new Date(input.nowSeconds * 1000).toISOString(),
    stale: true,
    degraded: `${input.reason}${historyNote}; no daily series to serve`,
  };
}

/**
 * /api/pool-daily-apr for Byreal CLMM: only the listed pool gets this series (anything else is null so the registry moves
 * on). GeckoTerminal's daily volume, the pool's on-chain fee and LP share, and TVL (stored per day where the store has it,
 * today's otherwise). Nothing is invented: a source that did not answer is named in `degraded` and the series keeps what
 * the others returned; with neither volume nor economics the last good series is served, otherwise a degraded empty
 * answer (never a 5xx) so a cold-start 429 does not crash the route.
 */
export async function byrealPoolDailyApr(poolId: string, deps: ByrealDailyAprDeps = {}): Promise<PoolDailyAprResult | null> {
  if (!byrealAllowlistedPool(poolId)) return null;
  const fetcher = deps.fetcher ?? fetch;
  const nowSeconds = deps.nowSeconds ?? Math.floor(Date.now() / 1000);
  const connection = deps.connection ?? rpcConnection();
  const lastDay = lastCompleteUtcDayStart(nowSeconds);
  const firstDay = lastDay - (DAILY_APR_DAYS - 1) * SECONDS_PER_DAY;
  const economics = async () => {
    const geckoRead = geckoPool(poolId, fetcher, { gate: deps.gate }); // queued on the shared gate before the volume call
    const pool = await readByrealPool(byrealReadDeps(connection), poolId);
    const [gecko, balances] = await Promise.all([geckoRead, vaultBalances(connection, pool)]);
    const priced = gecko ? await vaultUsd(connection, pool, gecko.priceByMint) : null;
    return { economics: byrealPoolEconomics(pool, balances, priced ?? gecko?.reserveUsd ?? null), createdAtSeconds: gecko?.createdAtSeconds ?? null };
  };
  const storedTvl = async (): Promise<{ tvl: ReadonlyMap<string, number>; problem?: string }> => {
    if (!deps.storedTvl) return { tvl: new Map() };
    try {
      return { tvl: await deps.storedTvl(poolId, utcDate(firstDay), utcDate(lastDay)) };
    } catch {
      return { tvl: new Map(), problem: "the stored daily TVL could not be read" };
    }
  };
  const [pool, volume, stored] = await Promise.all([
    economics().then((value) => ({ ok: true as const, ...value }), (error: unknown) => ({ ok: false as const, reason: error instanceof Error ? error.message : "pool read failed" })),
    geckoJson(fetcher, geckoOhlcvUrl("solana", poolId, "day", { limit: DAILY_APR_DAYS, currency: "usd" }), deps.gate),
    storedTvl(),
  ]);
  const economicsValue = pool.ok ? pool.economics : null;
  const volumes = volume.ok ? parseGeckoDailyVolumes(volume.body) : [];
  if (!economicsValue && volumes.length === 0) {
    const reason = `Byreal pool data did not answer (pool: ${pool.ok ? "no TVL or fee" : pool.reason}; volume: ${volume.ok ? "no daily volume" : volume.reason})`;
    const fallback = lastGoodFallback(poolId, reason);
    if (fallback) return fallback;
    let historyDays = 0;
    if (deps.storedHistory) {
      try {
        const points = await deps.storedHistory(poolId, utcDate(firstDay), utcDate(lastDay));
        historyDays = points.filter((point) => point.status === "ok").length;
      } catch {
        historyDays = 0;
      }
    }
    return degradedEmptySeries({ poolId, nowSeconds, reason, historyDays });
  }
  const lp = economicsValue ? lpFeeFraction(economicsValue.protocolFeeRate, economicsValue.fundFeeRate) : null;
  const points = buildByrealDailyAprPoints({
    volumes, feeRate: economicsValue?.feeRate ?? null, lpFeeFraction: lp, tvlUsd: economicsValue?.tvlUsd ?? null,
    createdAtSeconds: pool.ok ? pool.createdAtSeconds : null, nowSeconds, storedTvl: stored.tvl,
  });
  const storedDays = points.filter((point) => stored.tvl.has(point.date)).length;
  const sources = [
    ...(economicsValue ? ["Solana RPC: Byreal pool and fee config accounts, vault balances; GeckoTerminal pool (token prices, reserve)"] : []),
    ...(volumes.length ? [`${geckoPoolsUrl("solana")}/{pool}/ohlcv/day (USD volume)`] : []),
    ...(storedDays ? [`SoFinance store: the Byreal pool TVL saved once per UTC day (${storedDays} ${storedDays === 1 ? "day" : "days"})`] : []),
  ];
  const degraded = [
    !economicsValue && `the Byreal pool fee and TVL could not be read (${pool.ok ? "no TVL" : pool.reason})`,
    !volumes.length && `GeckoTerminal daily volume did not answer (${volume.ok ? "no days" : volume.reason})`,
    stored.problem,
  ].filter((reason): reason is string => Boolean(reason));
  const result: PoolDailyAprResult = {
    poolId, label: POOL_DAILY_APR_LABEL,
    assumptions: byrealDailyAprAssumptions({ storedDays, days: points.length, ...(stored.problem ? { storeProblem: stored.problem } : {}) }),
    feeRate: economicsValue?.feeRate ?? null,
    // Byreal's own published APR is not used.
    published: { dayFeeApr: null, weekFeeApr: null, monthFeeApr: null },
    points, sources, fetchedAt: new Date(nowSeconds * 1000).toISOString(),
    ...(degraded.length ? { degraded: degraded.join("; ") } : {}),
  };
  rememberLastGood(poolId, result);
  return result;
}
