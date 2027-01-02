import { AsyncCache } from "@/lib/async-cache";
import { createConcurrencyLimit } from "@/lib/concurrency-limit";
import type { HourlyClose } from "./historical-coverage";
import { RANGE_APR_FAILURE_TTL_MS } from "./retry-policy";

export type HourlyClosesClientResult = {
  closes: HourlyClose[];
  fetchedAt: string | null;
  stale: boolean;
  degraded: boolean;
};

/**
 * Browser reader for `/api/pool-hourly-closes` that several pools can share (the Portfolio asks for each
 * out-of-range pool). The browser never calls GeckoTerminal: the route is the only caller of the upstream, behind its
 * throttle gate and a 30-minute Data Cache, and this cache keeps a pool to one request per five minutes (the route's own
 * max-age) with at most two in flight.
 */
const limit = createConcurrencyLimit(2);
const cache = new AsyncCache<HourlyClosesClientResult>({ ttlMs: 5 * 60_000, failureTtlMs: RANGE_APR_FAILURE_TTL_MS });

/** Visible note when the route served last-good closes or an empty degraded answer. */
export function hourlyClosesStatusNote(result: Pick<HourlyClosesClientResult, "closes" | "fetchedAt" | "stale" | "degraded"> | null): string | null {
  if (!result) return null;
  const asOf = result.fetchedAt ? ` Data as of ${result.fetchedAt}.` : "";
  if (result.degraded && result.closes.length === 0) return `Hourly prices are temporarily unavailable.${asOf}`;
  if (result.stale) return `Hourly prices may be out of date.${asOf}`;
  return null;
}

async function request(poolId: string, mintA: string, mintB: string): Promise<HourlyClosesClientResult> {
  const params = new URLSearchParams({ poolId, mintA, mintB });
  const response = await fetch(`/api/pool-hourly-closes?${params}`);
  if (!response.ok) throw new Error("Hourly prices are not available right now");
  const body = await response.json() as { closes?: HourlyClose[]; fetchedAt?: string; stale?: boolean; degraded?: boolean } | null;
  if (!Array.isArray(body?.closes)) throw new Error("Hourly prices are not available right now");
  return {
    closes: body.closes.filter((candle) => candle && candle.close > 0),
    fetchedAt: typeof body.fetchedAt === "string" ? body.fetchedAt : null,
    stale: body.stale === true,
    degraded: body.degraded === true,
  };
}

export function loadHourlyClosesPayload(poolId: string, mintA: string, mintB: string): Promise<HourlyClosesClientResult> {
  return cache.get(`${poolId}|${mintA}|${mintB}`, () => limit(() => request(poolId, mintA, mintB)));
}

export function loadHourlyClosesClient(poolId: string, mintA: string, mintB: string): Promise<HourlyClose[]> {
  return loadHourlyClosesPayload(poolId, mintA, mintB).then((result) => result.closes);
}
