import { basePoolById, tickBand, BASE_RANGE_PRESETS, type BasePool, type BaseVenueId } from "@sofinance/engine/protocols/base-cl";
import { sqrtPriceAtTick } from "@sofinance/engine/range-apr/tick-math";
import { estimateRangeApr, RANGE_APR_REFERENCE_CAPITAL_USD, type AprBin } from "@/lib/range-apr/range-apr";
import type { PoolRangeAprPayload } from "@/lib/range-apr/types";
import { isIncompleteUtcDay } from "@/lib/apr-series";
import { readBasePoolApr } from "./apr-store";
import { centerTickFromCloses, readBaseHourlyCloses } from "./history";
import { readLiveBaseMarkets } from "./live";
import { readBasePoolState } from "./pool-state";

const ASSUMPTIONS = "The figure uses this pool's saved daily volume and TVL, placed on equal liquidity around the 30-day median price, and the listed fee. Fees not guaranteed.";

/** Range APR for a verified Base pool. Null when live prices or a saved day are missing. */
export async function baseRangeApr(venue: BaseVenueId, poolId: string, nowMs = Date.now()): Promise<PoolRangeAprPayload | null> {
  const pool = basePoolById(poolId);
  if (!pool || pool.venue !== venue) return null;
  const saved = await readBasePoolApr(pool.poolId);
  const markets = await readLiveBaseMarkets(nowMs);
  const market = markets?.get(pool.poolId) ?? null;
  const price1 = saved?.price1Usd ?? market?.price1Usd ?? null;
  if (price1 === null || !(price1 > 0)) return null;
  const nowSeconds = Math.floor(nowMs / 1000);
  const complete = (saved?.days ?? []).filter((day) => !isIncompleteUtcDay(day.time, nowSeconds) && day.tvlUsd !== null && day.tvlUsd > 0 && day.volumeUsd >= 0);
  // 7d is withheld until seven complete UTC days exist. A 24h figure is never shown in its place.
  if (!saved || complete.length < 7) return null;
  let state;
  try { state = await readBasePoolState(pool); }
  catch { return null; }
  const closes = await readBaseHourlyCloses(pool, nowMs).catch(() => []);
  const center = centerTickFromCloses(pool, state.tick, closes, Math.floor(nowMs / 1000));
  const spacing = pool.tickSpacing;
  const aligned = Math.floor(center / spacing) * spacing;
  const volume = complete.reduce((sum, day) => sum + day.volumeUsd, 0) / complete.length;
  const tvl = complete.reduce((sum, day) => sum + (day.tvlUsd ?? 0), 0) / complete.length;
  const bins: AprBin[] = [];
  for (let step = -50; step <= 50; step += 1) {
    bins.push({ tick: aligned + step * spacing, liquidity: 1e18, volumeUsd: step === 0 ? volume : 0 });
  }
  const model = {
    bins,
    currentSqrt: sqrtPriceAtTick(state.tick),
    usdPerRawB: price1 * 10 ** -pool.token1.decimals,
    avgDailyVolumeUsd: volume,
  };
  const inputs = {
    tickSpacing: spacing,
    ...model,
    feeRate: pool.listedFeeBps / 10_000,
    lpFeeFraction: 1,
    capitalUsd: RANGE_APR_REFERENCE_CAPITAL_USD,
    poolTvlUsd: tvl,
  };
  const presets = BASE_RANGE_PRESETS.map((preset) => {
    const band = tickBand(center, spacing, preset.steps);
    return {
      id: preset.id,
      tickLower: band.tickLower,
      tickUpper: band.tickUpper,
      priceLower: humanPrice(band.tickLower, pool),
      priceUpper: humanPrice(band.tickUpper, pool),
      estimate: estimateRangeApr(inputs, band),
    };
  });
  return {
    poolId: pool.poolId,
    fetchedAt: saved.fetchedAt,
    label: `${pool.labelA}/${pool.labelB}`,
    assumptions: ASSUMPTIONS,
    pool: {
      tickSpacing: spacing,
      tickCurrent: state.tick,
      currentPrice: humanPrice(state.tick, pool),
      decimalsA: pool.token0.decimals,
      decimalsB: pool.token1.decimals,
      feeRate: pool.listedFeeBps / 10_000,
      lpFeeFraction: 1,
      tvlUsd: tvl,
    },
    model,
    sample: {
      days: Math.min(complete.length, 7),
      dataDays: complete.length,
      volumeSource: "protocol-7d",
      volumeProtocol: venue,
      occupancySource: "current-price",
      candleCount: closes.length,
      unplacedVolumePct: 0,
      confidence: complete.length >= 7 ? "ok" : "low",
      degraded: complete.length < 7,
      issues: [],
    },
    referenceCapitalUsd: RANGE_APR_REFERENCE_CAPITAL_USD,
    presets,
    sources: ["geckoterminal"],
    published: { dayFeeApr: null, weekFeeApr: null },
  };
}

function humanPrice(tick: number, pool: BasePool): number {
  const raw = Math.exp(tick * Math.log(1.0001)) * 10 ** (pool.token0.decimals - pool.token1.decimals);
  return Number.isFinite(raw) && raw > 0 ? raw : 0;
}
