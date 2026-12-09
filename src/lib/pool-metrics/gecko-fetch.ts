import type { ThrottleGate } from "../range-apr/throttle-gate";
import { fetchJsonOnce } from "../range-apr/upstream-http";
import { isRetryableFailure, retryJson, type JsonResult, type RetryOptions } from "../range-apr/upstream-retry";
import { geckoGate } from "./gecko";

/** A 429 is never retried (it only deepens the throttle): the gate's cooldown and the caches take over. */
const notThrottled = (failure: Extract<JsonResult, { ok: false }>) => failure.status !== 429 && isRetryableFailure(failure.reason);

type GeckoGatedJsonOptions = {
  /** The per-instance GeckoTerminal gate; defaults to the shared one (tests pass their own so cooldowns do not leak). */
  gate?: ThrottleGate;
  timeoutMs?: number;
  /** Merged into the request (Next's `next.revalidate` lives here: the shared Data Cache serves stale on a 429). */
  init?: RequestInit;
  retry?: RetryOptions;
};

/**
 * One GeckoTerminal JSON GET through the shared rate-limit gate: calls are serialised and spaced, a 429 opens the
 * gate's cooldown (and is not retried), other transient failures are retried within the gate slot (capped by the
 * gate's `maxAttempts`), and a call refused during a cooldown comes back as a failed result, never a wait.
 * Never throws; the caller decides what a failure means (and logs it, without the request headers).
 */
export async function geckoGatedJson(fetcher: typeof fetch, url: string, options: GeckoGatedJsonOptions = {}): Promise<JsonResult> {
  const gate = options.gate ?? geckoGate;
  const retry = { attempts: 3, baseDelayMs: 300, maxDelayMs: 1_500, ...options.retry };
  const run = await gate.run(() => retryJson(
    async () => {
      const result = await fetchJsonOnce(fetcher, url, options.timeoutMs ?? 5_000, { ...options.init, ...(retry.signal ? { signal: retry.signal } : {}) });
      if (!result.ok && result.status === 429) gate.block(result.retryAfterMs);
      return result;
    },
    // Capped by the gate (the cron gate allows 1): a retry inside the slot would skip the gate's spacing.
    { ...retry, attempts: Math.min(retry.attempts, 2, gate.maxAttempts), shouldRetry: notThrottled },
  ));
  return "value" in run ? run.value : { ok: false, reason: `throttled (429); cooling down ${Math.ceil(run.blocked / 1000)}s` };
}
