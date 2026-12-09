import "server-only";

import { AsyncCache } from "../async-cache";
import { orientCandles, parseGeckoHourlyCandles } from "../range-apr/gecko-candles";
import { ThrottleGate } from "../range-apr/throttle-gate";
import { fetchJsonOnce } from "../range-apr/upstream-http";
import { geckoGate, geckoOhlcvUrl } from "./gecko";

/**
 * Hourly token-currency closes for one pool, read server-side.
 * GeckoTerminal is called through the shared gate (one in-flight call per instance, cooldown after a 429)
 * and Next's Data Cache (`revalidate`), plus this process cache, so a visitor never calls GeckoTerminal
 * and repeat opens share one response. 30 days of hours is 720; the call asks for 1000, under the
 * upstream cap, so both the 7-day and 30-day windows come from a single response.
 */
const REVALIDATE_SECONDS = 30 * 60;
const LIMIT = 1_000;
const TIMEOUT_MS = 5_000;

export type HourlyClosePoint = { time: number; close: number };

export type HourlyCloses = { closes: HourlyClosePoint[]; fetchedAt: string };

const cache = new AsyncCache<HourlyCloses>({ ttlMs: REVALIDATE_SECONDS * 1_000, failureTtlMs: 15_000 });

export function clearHourlyClosesCache() {
  cache.clear();
}

export async function loadHourlyCloses(input: {
  poolId: string;
  mintA: string;
  mintB: string;
  fetcher?: typeof fetch;
  gate?: ThrottleGate;
}): Promise<HourlyCloses> {
  const key = `${input.poolId}|${input.mintA}|${input.mintB}`;
  const fetcher = input.fetcher ?? fetch;
  const gate = input.gate ?? geckoGate;
  return cache.get(key, async () => {
    const url = geckoOhlcvUrl("solana", input.poolId, "hour", { limit: LIMIT, currency: "token" });
    const run = await gate.run(() => fetchJsonOnce(fetcher, url, TIMEOUT_MS, { next: { revalidate: REVALIDATE_SECONDS } }));
    if (!("value" in run)) throw new Error("Hourly prices are cooling down after a rate limit.");
    const result = run.value;
    if (!result.ok) {
      if (result.status === 429) gate.block(result.retryAfterMs);
      throw new Error("Hourly prices are not available right now.");
    }
    const parsed = parseGeckoHourlyCandles(result.body);
    const oriented = orientCandles("solana", parsed, input.mintA, input.mintB);
    if (!oriented) throw new Error("Hourly prices could not be matched to this pool.");
    return {
      closes: oriented.map((candle) => ({ time: candle.time, close: candle.close })),
      fetchedAt: new Date().toISOString(),
    };
  });
}
