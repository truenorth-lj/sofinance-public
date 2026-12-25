import "server-only";

import { geckoOhlcvUrl } from "@/lib/pool-metrics/gecko";
import { isIncompleteUtcDay, utcDayStart } from "@/lib/apr-series";
import type { ThrottleGate } from "@/lib/range-apr/throttle-gate";
import { type BasePool } from "@sofinance/engine/protocols/base-cl";
import { readBasePoolApr, saveBasePoolApr, type BaseAprDay, type BaseAprRecord } from "./apr-store";
import { mergeCronDays } from "./days";
import { BaseMarketThrottled, gatedGeckoFetch, readLiveBaseMarkets, type LiveBaseMarket } from "./live";
import { feeRateFromPips, readBasePoolFee } from "./fee";
import { readBasePoolState } from "./pool-state";

export type BaseAprRefresh = { outcome: "fresh" | "error" | "throttled"; issue: string | null };

export type BaseAprRefreshOptions = { gate?: ThrottleGate; signal?: AbortSignal };

/** Fetch live market, chain price and daily volume, then persist. A failed fetch is an error and writes nothing. */
export async function refreshBasePoolApr(
  pool: BasePool, nowMs = Date.now(), fetcher: typeof fetch = fetch, options: BaseAprRefreshOptions = {},
): Promise<BaseAprRefresh> {
  const pair = `${pool.labelA}/${pool.labelB}`;
  try {
    const markets = await readLiveBaseMarkets(nowMs, fetcher, options.gate);
    const market = markets?.get(pool.poolId) ?? null;
    if (!market) return { outcome: "error", issue: `${pair}: live market data unavailable` };
    const state = await readBasePoolState(pool);
    const fee = await readBasePoolFee(pool, nowMs);
    const volumes = await readDailyVolumes(pool, fetcher, options.gate);
    const previous = await readBasePoolApr(pool.poolId);
    const observedPips = fee.source === "live" ? fee.feePips : previous?.feePips;
    const observedUnstaked = fee.source === "live" ? fee.unstakedFeePips : (previous?.unstakedFeePips ?? null);
    const days = mergeDays(previous?.days ?? [], volumes, market, feeRateFromPips(fee.feePips) * fee.lpFeeFraction, nowMs, observedPips, fee.lpFeeFraction, observedUnstaked);
    const record: BaseAprRecord = {
      poolId: pool.poolId,
      fetchedAt: market.fetchedAt,
      tvlUsd: market.tvlUsd,
      volume24hUsd: market.volume24hUsd,
      price0Usd: market.price0Usd,
      price1Usd: market.price1Usd,
      tick: state.tick,
      sqrtPriceX96: state.sqrtPriceX96.toString(),
      days,
      // Only a live read is an observation. A delayed stand-in must not overwrite the last saved fee.
      ...(fee.source === "live" ? { feePips: fee.feePips, unstakedFeePips: fee.unstakedFeePips } : {
        ...(typeof previous?.feePips === "number" ? { feePips: previous.feePips } : {}),
        ...(previous && "unstakedFeePips" in previous ? { unstakedFeePips: previous.unstakedFeePips } : {}),
      }),
    };
    if (options.signal?.aborted) throw new Error("refresh aborted");
    await saveBasePoolApr(record);
    return { outcome: "fresh", issue: null };
  } catch (error) {
    if (error instanceof BaseMarketThrottled) return { outcome: "throttled", issue: `${pair}: GeckoTerminal throttled` };
    const message = error instanceof Error ? error.message : "live pool data unavailable";
    return { outcome: "error", issue: `${pair}: ${message}` };
  }
}

export function publishedFromDays(days: readonly BaseAprDay[], nowMs: number): { dayFeeApr: number | null; weekFeeApr: number | null; monthFeeApr: number | null } {
  const complete = days.filter((day) => !isIncompleteUtcDay(day.time, Math.floor(nowMs / 1000)) && day.aprPct !== null);
  const latest = complete.at(-1)?.aprPct ?? null;
  return {
    dayFeeApr: latest,
    weekFeeApr: windowAverage(complete, 7),
    monthFeeApr: windowAverage(complete, 30),
  };
}

function windowAverage(days: readonly BaseAprDay[], count: number): number | null {
  const slice = days.slice(-count);
  if (slice.length < count) return null;
  const values = slice.map((day) => day.aprPct).filter((value): value is number => value !== null);
  if (values.length < count) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function mergeDays(
  saved: readonly BaseAprDay[],
  volumes: readonly { time: number; volumeUsd: number }[],
  market: LiveBaseMarket,
  feeRate: number,
  nowMs: number,
  feePips?: number,
  lpFeeFraction = 1,
  unstakedFeePips: number | null = null,
): BaseAprDay[] {
  return mergeCronDays({
    saved, volumes, todayStart: utcDayStart(Math.floor(nowMs / 1000)), liveTvlUsd: market.tvlUsd, feeRate, feePips, lpFeeFraction, unstakedFeePips,
  });
}

async function readDailyVolumes(pool: BasePool, fetcher: typeof fetch, gate?: ThrottleGate): Promise<{ time: number; volumeUsd: number }[]> {
  const response = await gatedGeckoFetch(geckoOhlcvUrl("base", pool.poolId, "day", { limit: 30, currency: "usd" }), fetcher, gate);
  if (!response.ok) throw new Error(`GeckoTerminal daily candles HTTP ${response.status}`);
  const body = await response.json() as { data?: { attributes?: { ohlcv_list?: unknown[] } } };
  const list = body.data?.attributes?.ohlcv_list;
  if (!Array.isArray(list)) throw new Error("GeckoTerminal daily candles unavailable");
  const points: { time: number; volumeUsd: number }[] = [];
  for (const row of list) {
    if (!Array.isArray(row) || row.length < 6) continue;
    const time = Number(row[0]);
    const volumeUsd = Number(row[5]);
    if (!Number.isFinite(time) || !Number.isFinite(volumeUsd) || volumeUsd < 0) continue;
    points.push({ time: utcDayStart(time), volumeUsd });
  }
  return points;
}
