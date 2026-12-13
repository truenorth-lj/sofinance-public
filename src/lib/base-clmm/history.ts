import "server-only";

import { type BasePool } from "@sofinance/engine/protocols/base-cl";
import { geckoOhlcvUrl } from "@/lib/pool-metrics/gecko";
import { parseGeckoHourlyCandles } from "@/lib/range-apr/gecko-candles";
import { closesInWindow, hasEnoughHistory, medianClose, type HourlyClose } from "@/lib/range-apr/historical-coverage";
import { ThrottleGate } from "@/lib/range-apr/throttle-gate";

const gate = new ThrottleGate({ minSpacingMs: 6_000, defaultCooldownMs: 60_000 });
const FRESH_MS = 30 * 60_000;
const cache = new Map<string, { at: number; closes: HourlyClose[] }>();

/** Hourly closes for one pool. A failed fetch returns [] and does not refresh the timestamp of a previous success. */
export async function readBaseHourlyCloses(pool: BasePool, now = Date.now()): Promise<HourlyClose[]> {
  const key = pool.poolId.toLowerCase();
  const hit = cache.get(key);
  if (hit && now - hit.at < FRESH_MS) return hit.closes;
  try {
    const gated = await gate.run(async () => fetch(geckoOhlcvUrl("base", pool.poolId, "hour", { limit: 720, currency: "token" }), {
      headers: { accept: "application/json" },
    }));
    if ("blocked" in gated) return hit?.closes ?? [];
    const response = gated.value;
    if (response.status === 429) { gate.block(60_000); return hit?.closes ?? []; }
    if (!response.ok) return hit?.closes ?? [];
    const parsed = parseGeckoHourlyCandles(await response.json());
    const closes = parsed.candles.map((candle) => ({ time: candle.time, close: candle.close }));
    cache.set(key, { at: now, closes });
    return closes;
  } catch {
    return hit?.closes ?? [];
  }
}

/**
 * Tick the range presets are centered on. A 30-day median when the closes are in this pool's price;
 * otherwise the live tick (the same market fallback the other venues use when history is missing).
 */
export function centerTickFromCloses(pool: BasePool, tickCurrent: number, closes: readonly HourlyClose[], nowSeconds: number): number {
  const window = closesInWindow(closes, "30d", nowSeconds);
  if (!hasEnoughHistory(window.length)) return tickCurrent;
  const median = medianClose(window);
  const market = humanPrice(tickCurrent, pool);
  if (median === null || !(market > 0) || median < market * 0.5 || median > market * 1.5) return tickCurrent;
  const raw = median / 10 ** (pool.token0.decimals - pool.token1.decimals);
  if (!(raw > 0)) return tickCurrent;
  const tick = Math.round(Math.log(raw) / Math.log(1.0001));
  return Number.isFinite(tick) ? tick : tickCurrent;
}

function humanPrice(tick: number, pool: BasePool): number {
  const raw = Math.exp(tick * Math.log(1.0001)) * 10 ** (pool.token0.decimals - pool.token1.decimals);
  return Number.isFinite(raw) && raw > 0 ? raw : 0;
}
