import "server-only";

import { AsyncCache } from "../async-cache";
import { orientCandles, parseGeckoHourlyCandles } from "../range-apr/gecko-candles";
import { ThrottleGate } from "../range-apr/throttle-gate";
import { fetchJsonOnce } from "../range-apr/upstream-http";
import { logSafeWarn } from "../safe-error-log";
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
/** Last good closes may stand in for a transient 429 / cooldown / timeout for this long. */
const STALE_GOOD_MAX_MS = 48 * 3_600_000;
const STALE_TTL_MS = 15_000;
const DEFAULT_RETRY_AFTER_S = 20;

type HourlyClosePoint = { time: number; close: number };

export type HourlyCloses = { closes: HourlyClosePoint[]; fetchedAt: string; stale?: boolean };

/** Transient GeckoTerminal miss with nothing cached: the route answers 503 + Retry-After and does not report to Sentry. */
export class HourlyClosesUnavailableError extends Error {
  readonly retryAfterSeconds: number;
  constructor(retryAfterSeconds: number) {
    super("Hourly prices are not available right now.");
    this.name = "HourlyClosesUnavailableError";
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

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

function retryAfterSeconds(gate: ThrottleGate, retryAfterMs?: number): number {
  const fromGate = gate.blockedForMs();
  const ms = retryAfterMs !== undefined && Number.isFinite(retryAfterMs) ? retryAfterMs : fromGate;
  return Math.max(1, Math.ceil((ms > 0 ? ms : DEFAULT_RETRY_AFTER_S * 1_000) / 1_000));
}

function staleOrUnavailable(key: string, gate: ThrottleGate, reason: string, retryAfterMs?: number): HourlyCloses {
  const last = lastGoodCloses.get(key);
  const nowMs = Date.now();
  if (last && nowMs - last.atMs <= STALE_GOOD_MAX_MS) {
    logSafeWarn("Hourly closes: serving last good closes after upstream miss", { key, reason, ageMs: nowMs - last.atMs });
    return { ...last.value, stale: true };
  }
  logSafeWarn("Hourly closes: upstream unavailable and no last good closes", { key, reason });
  throw new HourlyClosesUnavailableError(retryAfterSeconds(gate, retryAfterMs));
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
    if (!("value" in run)) return staleOrUnavailable(key, gate, `throttled (429); cooling down ${Math.ceil(run.blocked / 1000)}s`, run.blocked);
    const result = run.value;
    if (!result.ok) {
      if (result.status === 429) gate.block(result.retryAfterMs);
      const transient = result.status === 429 || result.status === undefined || (result.status !== undefined && result.status >= 500);
      if (transient) return staleOrUnavailable(key, gate, result.reason, result.retryAfterMs);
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
