import "server-only";

import { type BasePool } from "@sofinance/engine/protocols/base-cl";
import { geckoOhlcvUrl } from "@/lib/pool-metrics/gecko";
import { geckoGatedJson } from "@/lib/pool-metrics/gecko-fetch";
import { orientCandles, parseGeckoHourlyCandles, type RawCandle } from "@/lib/range-apr/gecko-candles";
import { closesInWindow, hasEnoughHistory, medianClose, type HourlyClose } from "@/lib/range-apr/historical-coverage";

const FRESH_MS = 30 * 60_000;
const cache = new Map<string, { at: number; candles: RawCandle[]; closes: HourlyClose[] }>();

export function resetBaseHourlyHistoryForTests(): void {
  cache.clear();
}

async function loadHourly(pool: BasePool, now: number): Promise<{ candles: RawCandle[]; closes: HourlyClose[] }> {
  const key = pool.poolId.toLowerCase();
  const hit = cache.get(key);
  if (hit && now - hit.at < FRESH_MS) return hit;
  try {
    const result = await geckoGatedJson(fetch, geckoOhlcvUrl("base", pool.poolId, "hour", { limit: 720, currency: "token" }));
    if (!result.ok) return hit ?? { candles: [], closes: [] };
    const parsed = parseGeckoHourlyCandles(result.body);
    const oriented = orientCandles("base", parsed, pool.token0.address, pool.token1.address) ?? parsed.candles;
    const closes = oriented.map((candle) => ({ time: candle.time, close: candle.close }));
    const row = { at: now, candles: oriented, closes };
    cache.set(key, row);
    return row;
  } catch {
    return hit ?? { candles: [], closes: [] };
  }
}

/** Hourly closes for one pool. A failed fetch returns [] and does not refresh the timestamp of a previous success. */
export async function readBaseHourlyCloses(pool: BasePool, now = Date.now()): Promise<HourlyClose[]> {
  return (await loadHourly(pool, now)).closes;
}

/** Full hourly candles (OHLCV), oriented so prices are token1 per token0. */
export async function readBaseHourlyCandles(pool: BasePool, now = Date.now()): Promise<RawCandle[]> {
  return (await loadHourly(pool, now)).candles;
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
