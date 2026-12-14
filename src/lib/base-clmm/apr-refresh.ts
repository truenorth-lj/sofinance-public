import "server-only";

import { geckoOhlcvUrl } from "@/lib/pool-metrics/gecko";
import { isIncompleteUtcDay, utcDayStart } from "@/lib/apr-series";
import { estimateFeeAprPct } from "@/lib/rwa-pairing";
import { type BasePool } from "@sofinance/engine/protocols/base-cl";
import { readBasePoolApr, saveBasePoolApr, type BaseAprDay, type BaseAprRecord } from "./apr-store";
import { readLiveBaseMarkets, type LiveBaseMarket } from "./live";
import { readBasePoolState } from "./pool-state";

export type BaseAprRefresh = { outcome: "fresh" | "error"; issue: string | null };

/** Fetch live market, chain price and daily volume, then persist. A failed fetch is an error and writes nothing. */
export async function refreshBasePoolApr(pool: BasePool, nowMs = Date.now(), fetcher: typeof fetch = fetch): Promise<BaseAprRefresh> {
  try {
    const markets = await readLiveBaseMarkets(nowMs, fetcher);
    const market = markets?.get(pool.poolId) ?? null;
    if (!market) return { outcome: "error", issue: `${pool.labelA}/${pool.labelB}: live market data unavailable` };
    const state = await readBasePoolState(pool);
    const volumes = await readDailyVolumes(pool, fetcher);
    const previous = await readBasePoolApr(pool.poolId);
    const days = mergeDays(previous?.days ?? [], volumes, market, pool.listedFeeBps / 10_000, nowMs);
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
    };
    await saveBasePoolApr(record);
    return { outcome: "fresh", issue: null };
  } catch (error) {
    const message = error instanceof Error ? error.message : "live pool data unavailable";
    return { outcome: "error", issue: `${pool.labelA}/${pool.labelB}: ${message}` };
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
): BaseAprDay[] {
  const byTime = new Map<number, BaseAprDay>();
  for (const day of saved) byTime.set(day.time, { ...day });
  const today = utcDayStart(Math.floor(nowMs / 1000));
  for (const volume of volumes) {
    const existing = byTime.get(volume.time);
    const tvlUsd = existing?.tvlUsd ?? (volume.time === today ? market.tvlUsd : null);
    byTime.set(volume.time, {
      time: volume.time, volumeUsd: volume.volumeUsd, tvlUsd, aprPct: feeApr(volume.volumeUsd, tvlUsd, feeRate),
    });
  }
  return [...byTime.values()].sort((left, right) => left.time - right.time);
}

function feeApr(volumeUsd: number, tvlUsd: number | null, feeRate: number): number | null {
  if (tvlUsd === null || tvlUsd <= 0 || !Number.isFinite(feeRate) || feeRate < 0) return null;
  return estimateFeeAprPct(volumeUsd * feeRate, tvlUsd);
}

async function readDailyVolumes(pool: BasePool, fetcher: typeof fetch): Promise<{ time: number; volumeUsd: number }[]> {
  const response = await fetcher(geckoOhlcvUrl("base", pool.poolId, "day", { limit: 30, currency: "usd" }), {
    headers: { accept: "application/json" },
  });
  if (!response.ok) return [];
  const body = await response.json() as { data?: { attributes?: { ohlcv_list?: unknown[] } } };
  const list = body.data?.attributes?.ohlcv_list;
  if (!Array.isArray(list)) return [];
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
