import { AsyncCache } from "@/lib/async-cache";
import { createConcurrencyLimit } from "@/lib/concurrency-limit";
import type { HourlyClose } from "./historical-coverage";
import { RANGE_APR_FAILURE_TTL_MS } from "./retry-policy";

/**
 * Browser reader for `/api/pool-hourly-closes` that several pools can share (the Portfolio asks for each
 * out-of-range pool). The browser never calls GeckoTerminal: the route is the only caller of the upstream, behind its
 * throttle gate and a 30-minute Data Cache, and this cache keeps a pool to one request per five minutes (the route's own
 * max-age) with at most two in flight.
 */
const limit = createConcurrencyLimit(2);
const cache = new AsyncCache<HourlyClose[]>({ ttlMs: 5 * 60_000, failureTtlMs: RANGE_APR_FAILURE_TTL_MS });

async function request(poolId: string, mintA: string, mintB: string): Promise<HourlyClose[]> {
  const params = new URLSearchParams({ poolId, mintA, mintB });
  const response = await fetch(`/api/pool-hourly-closes?${params}`);
  if (!response.ok) throw new Error("Hourly prices are not available right now");
  const body = await response.json() as { closes?: HourlyClose[] } | null;
  if (!Array.isArray(body?.closes)) throw new Error("Hourly prices are not available right now");
  return body.closes.filter((candle) => candle && candle.close > 0);
}

export function loadHourlyClosesClient(poolId: string, mintA: string, mintB: string): Promise<HourlyClose[]> {
  return cache.get(`${poolId}|${mintA}|${mintB}`, () => limit(() => request(poolId, mintA, mintB)));
}
