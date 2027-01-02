import "server-only";

import { AsyncCache } from "../async-cache";
import { orientCandles, parseGeckoHourlyCandles } from "../range-apr/gecko-candles";
import { ThrottleGate } from "../range-apr/throttle-gate";
import { logSafeWarn } from "../safe-error-log";
import { geckoGate, geckoOhlcvUrl } from "./gecko";
import { geckoGatedJson, isGeckoRateLimited } from "./gecko-fetch";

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
/** Last good closes may stand in for a transient 429 / cooldown / timeout for this long. */
const STALE_GOOD_MAX_MS = 48 * 3_600_000;
const STALE_TTL_MS = 15_000;

type HourlyClosePoint = { time: number; close: number };

type HourlyCloses = { closes: HourlyClosePoint[]; fetchedAt: string; stale?: boolean; degraded?: boolean };

const cache = new AsyncCache<HourlyCloses>({
  ttlMs: REVALIDATE_SECONDS * 1_000,
  failureTtlMs: 15_000,
  ttlFor: (value) => (value.stale ? STALE_TTL_MS : REVALIDATE_SECONDS * 1_000),
});
const lastGoodCloses = new Map<string, { atMs: number; value: HourlyCloses }>();

export function clearHourlyClosesCache() {
  cache.clear();
  lastGoodCloses.clear();
}

function staleOrDegraded(key: string, reason: string): HourlyCloses {
  const last = lastGoodCloses.get(key);
  const nowMs = Date.now();
  if (last && nowMs - last.atMs <= STALE_GOOD_MAX_MS) {
    logSafeWarn("Hourly closes: serving last good closes after upstream miss", { key, reason, ageMs: nowMs - last.atMs });
    return { ...last.value, stale: true };
  }
  logSafeWarn("Hourly closes: upstream unavailable and no last good closes", { key, reason });
  return { closes: [], fetchedAt: new Date().toISOString(), stale: true, degraded: true };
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
    const result = await geckoGatedJson(fetcher, url, {
      gate,
      timeoutMs: TIMEOUT_MS,
      init: { next: { revalidate: REVALIDATE_SECONDS } },
    });
    if (!result.ok) {
      const transient = isGeckoRateLimited(result) || result.status === undefined || (result.status !== undefined && result.status >= 500);
      if (transient) return staleOrDegraded(key, result.reason);
      throw new Error("Hourly prices are not available right now.");
    }
    const parsed = parseGeckoHourlyCandles(result.body);
    const oriented = orientCandles("solana", parsed, input.mintA, input.mintB);
    if (!oriented) throw new Error("Hourly prices could not be matched to this pool.");
    const value: HourlyCloses = {
      closes: oriented.map((candle) => ({ time: candle.time, close: candle.close })),
      fetchedAt: new Date().toISOString(),
    };
    lastGoodCloses.set(key, { atMs: Date.now(), value });
    return value;
  });
}
