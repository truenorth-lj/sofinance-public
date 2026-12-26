import "server-only";

import { RAYDIUM_API_V3 } from "./rwa-pairs";
import { lpFeeFraction } from "./range-apr/build-model";
import {
  POOL_DAILY_APR_LABEL,
  buildPoolDailyAprPoints,
  parseGeckoDailyVolumes,
  parseRaydiumLiquidityLine,
  parseRaydiumPoolSnapshot,
  poolDailyAprAssumptions,
  type RaydiumPoolSnapshot,
} from "./pool-daily-apr-math";
import type { DailyAprPoint } from "./apr-series";
import { geckoGate, geckoOhlcvUrl, geckoPoolsUrl } from "./pool-metrics/gecko";

const RAYDIUM_LIQUIDITY_LINE = `${RAYDIUM_API_V3}/pools/line/liquidity`;
export const RAYDIUM_POOL_IDS = `${RAYDIUM_API_V3}/pools/info/ids`;
const GECKO_TERMINAL_OHLCV = geckoPoolsUrl("solana");

const STALE_THRESHOLD_MS = 3_600_000;
/** A degraded answer (`PoolDailyAprResult.degraded`) is reused for a minute only. */
export const DEGRADED_CACHE_TTL_MS = 60_000;
const CACHE_MAX = 64;
const USER_AGENT = "SoFinance/0.1 (pool daily APR; +https://sofinancelab.xyz)";

export type PoolDailyAprResult = {
  poolId: string;
  label: string;
  assumptions: string;
  feeRate: number | null;
  published: {
    dayFeeApr: number | null;
    weekFeeApr: number | null;
    monthFeeApr: number | null;
  };
  points: DailyAprPoint[];
  sources: string[];
  fetchedAt: string;
  cachedAt?: string;
  stale?: boolean;
  ageSeconds?: number;
  /**
   * Why this answer is incomplete (a source did not answer, so a fallback was used), when it is. A degraded answer is
   * cached only briefly (route and loader) so it is replaced as soon as the source is back. Absent on a full answer.
   */
  degraded?: string;
};

type FetchPoolDailyAprOptions = {
  fetcher?: typeof fetch;
  nowSeconds?: number;
  bypassCache?: boolean;
  /**
   * Serve only a pool Raydium's pool info confirmed (`/pools/info/ids` answered with this pool's row); anything else
   * throws `RaydiumPoolUnconfirmedError` before any cache write. Used when a registered DEX could not say whether it
   * lists the pool, so an outage there never becomes a cached Raydium-shaped series. Never joins or leaves an in-flight
   * refresh (another caller's run may have accepted a failed pool-info read).
   */
  requireRaydiumPool?: boolean;
};

/**
 * Raydium's pool info answered and has no pool at this address (`data: [null]`). Thrown before anything is cached, so a
 * pool another DEX lists (or a mistyped address) never gets a Raydium-shaped series of nulls.
 */
export class NotRaydiumPoolError extends Error {
  constructor(readonly poolId: string) {
    super("No supported pool has that address.");
    this.name = "NotRaydiumPoolError";
  }
}

/** True when the /pools/info/ids answer is a successful lookup with no pool in it. */
/** Raydium's pool info could not confirm this pool (no answer, or no row for it). Thrown before anything is cached. */
class RaydiumPoolUnconfirmedError extends Error {
  constructor(poolId: string) {
    super(`Raydium pool info did not confirm pool ${poolId}`);
    this.name = "RaydiumPoolUnconfirmedError";
  }
}

/** `/pools/info/ids` answered with a row for this pool (its `id`, when present, must be this address). */
function raydiumHasPool(body: unknown, poolId: string): boolean {
  if (!body || typeof body !== "object" || Array.isArray(body)) return false;
  const envelope = body as { success?: unknown; data?: unknown };
  if (envelope.success !== true || !Array.isArray(envelope.data)) return false;
  return envelope.data.some((row) => row && typeof row === "object" && ((row as { id?: unknown }).id ?? poolId) === poolId);
}

function raydiumHasNoPool(body: unknown): boolean {
  if (!body || typeof body !== "object" || Array.isArray(body)) return false;
  const envelope = body as { success?: unknown; data?: unknown };
  if (envelope.success !== true || !Array.isArray(envelope.data)) return false;
  return !envelope.data.some((row) => row && typeof row === "object");
}

const cache = new Map<string, { value: PoolDailyAprResult; createdAt: number }>();
const refreshLocks = new Map<string, Promise<PoolDailyAprResult>>();

function rememberPoolDailyApr(poolId: string, value: PoolDailyAprResult) {
  if (cache.size >= CACHE_MAX && !cache.has(poolId)) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(poolId, { value, createdAt: Date.now() });
}

export function getCachedPoolDailyApr(poolId: string): (PoolDailyAprResult & { cacheHit: true }) | null {
  const entry = cache.get(poolId);
  if (!entry) return null;
  const ageMs = Date.now() - entry.createdAt;
  if (entry.value.degraded && ageMs >= DEGRADED_CACHE_TTL_MS) {
    cache.delete(poolId);
    return null;
  }
  return {
    ...entry.value,
    cachedAt: new Date(entry.createdAt).toISOString(),
    stale: ageMs > STALE_THRESHOLD_MS,
    ageSeconds: Math.round(ageMs / 1000),
    cacheHit: true,
  };
}

export function clearPoolDailyAprCache() {
  cache.clear();
}

async function fetchJson(
  fetcher: typeof fetch, url: string, timeoutMs: number, init: RequestInit = {},
): Promise<unknown> {
  const response = await fetcher(url, {
    ...init,
    headers: {
      Accept: "application/json",
      "User-Agent": USER_AGENT,
    },
    signal: init.signal ? AbortSignal.any([init.signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) {
    throw new Error(`Upstream request failed (${response.status})`);
  }
  return response.json();
}

async function safeJson(
  fetcher: typeof fetch,
  url: string,
  timeoutMs: number,
  init?: RequestInit,
): Promise<{ ok: true; body: unknown } | { ok: false; reason: string }> {
  try {
    const body = await fetchJson(fetcher, url, timeoutMs, init);
    return { ok: true, body };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : "request failed" };
  }
}

/** GeckoTerminal through the shared per-instance gate: a cooldown after any 429 skips the call. */
export async function geckoJson(fetcher: typeof fetch, url: string): Promise<{ ok: true; body: unknown } | { ok: false; reason: string }> {
  const run = await geckoGate.run(async () => {
    const result = await safeJson(fetcher, url, 20_000, { next: { revalidate: 3_600 } });
    if (!result.ok && /\b429\b/.test(result.reason)) geckoGate.block();
    return result;
  });
  return "value" in run ? run.value : { ok: false, reason: `throttled (429); cooling down ${Math.ceil(run.blocked / 1000)}s` };
}

export async function fetchPoolDailyApr(
  poolId: string,
  options: FetchPoolDailyAprOptions = {},
): Promise<PoolDailyAprResult> {
  const fetcher = options.fetcher ?? fetch;
  const nowSeconds = options.nowSeconds ?? Math.floor(Date.now() / 1000);

  const shared = !options.bypassCache && !options.requireRaydiumPool;
  if (shared && refreshLocks.has(poolId)) {
    return refreshLocks.get(poolId)!;
  }

  const work = (async () => {
    try {
      const idsUrl = `${RAYDIUM_POOL_IDS}?ids=${encodeURIComponent(poolId)}`;
      const lineUrl = `${RAYDIUM_LIQUIDITY_LINE}?id=${encodeURIComponent(poolId)}`;
      const geckoUrl = geckoOhlcvUrl("solana", poolId, "day", { limit: 90, currency: "usd" });

      const [ids, line, gecko] = await Promise.all([
        safeJson(fetcher, idsUrl, 20_000),
        safeJson(fetcher, lineUrl, 20_000),
        geckoJson(fetcher, geckoUrl),
      ]);

      if (ids.ok && raydiumHasNoPool(ids.body)) throw new NotRaydiumPoolError(poolId);
      if (options.requireRaydiumPool && !(ids.ok && raydiumHasPool(ids.body, poolId))) throw new RaydiumPoolUnconfirmedError(poolId);

      const sources: string[] = [];
      let snapshot: RaydiumPoolSnapshot = {
        feeRate: null,
        tvlUsd: null,
        dayVolumeUsd: null,
        dayVolumeFeeUsd: null,
        dayFeeApr: null,
        weekFeeApr: null,
        monthFeeApr: null,
      };
      if (ids.ok) {
        snapshot = parseRaydiumPoolSnapshot(ids.body);
        sources.push(`${RAYDIUM_POOL_IDS} (feeRate, current TVL, day/week/month feeApr)`);
      }
      const tvl = line.ok ? parseRaydiumLiquidityLine(line.body) : [];
      if (line.ok) sources.push(`${RAYDIUM_LIQUIDITY_LINE} (daily TVL, ≤30d)`);
      const volumes = gecko.ok ? parseGeckoDailyVolumes(gecko.body) : [];
      if (gecko.ok) sources.push(`${GECKO_TERMINAL_OHLCV}/{pool}/ohlcv/day (USD volume)`);

      if (!ids.ok && !line.ok && !gecko.ok) {
        throw new Error("Pool daily APR upstreams failed");
      }

      const fraction = lpFeeFraction(snapshot.protocolFeeRate ?? null, snapshot.fundFeeRate ?? null);
      const points = buildPoolDailyAprPoints({
        volumes,
        tvl,
        snapshot,
        nowSeconds,
        lpFeeFraction: fraction,
      });

      const degraded = [
        !ids.ok && `Raydium pool info did not answer (${ids.reason})`,
        !line.ok && `Raydium daily TVL did not answer (${line.reason})`,
        !gecko.ok && `GeckoTerminal daily volume did not answer (${gecko.reason})`,
      ].filter((reason): reason is string => Boolean(reason));
      const result: PoolDailyAprResult = {
        poolId,
        label: POOL_DAILY_APR_LABEL,
        assumptions: poolDailyAprAssumptions({ feesNetted: true }),
        feeRate: snapshot.feeRate,
        published: {
          dayFeeApr: snapshot.dayFeeApr,
          weekFeeApr: snapshot.weekFeeApr,
          monthFeeApr: snapshot.monthFeeApr,
        },
        points,
        sources,
        fetchedAt: new Date(nowSeconds * 1000).toISOString(),
        ...(degraded.length ? { degraded: degraded.join("; ") } : {}),
      };
      rememberPoolDailyApr(poolId, result);
      return result;
    } finally {
      if (shared) refreshLocks.delete(poolId);
    }
  })();

  if (shared) refreshLocks.set(poolId, work);
  return work;
}
