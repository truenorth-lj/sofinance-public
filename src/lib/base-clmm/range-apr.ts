import { basePoolById, tickBand, BASE_RANGE_PRESETS, type BasePool, type BaseVenueId } from "@sofinance/engine/protocols/base-cl";
import { exactTickFromUiPrice, sqrtPriceAtTick } from "@sofinance/engine/range-apr/tick-math";
import { estimateRangeApr, RANGE_APR_REFERENCE_CAPITAL_USD, type AprBin } from "@/lib/range-apr/range-apr";
import type { PoolRangeAprPayload } from "@/lib/range-apr/types";
import { isIncompleteUtcDay } from "@/lib/apr-series";
import { buildAprBins, sampleConfidence } from "@/lib/range-apr/build-model";
import { candlesInWindow } from "@/lib/range-apr/daily-volume";
import { binVolumeShares, candlesToTickCandles } from "@/lib/range-apr/occupancy";
import { readBasePoolApr } from "./apr-store";
import { publishedFromDays } from "./apr-refresh";
import { feeRateFromPips, readBasePoolFee } from "./fee";
import { centerTickFromCloses, readBaseHourlyCandles } from "./history";
import { readBasePoolLiquidity } from "./liquidity";
import { readLiveBaseMarkets } from "./live";
import { readBasePoolState } from "./pool-state";

const ASSUMPTIONS = "The figure uses this pool's saved daily volume and TVL, placed on the pool's on-chain liquidity with hourly price history, and the live pool fee. Fees not guaranteed.";

const UNAVAILABLE = { status: "unavailable" as const, reason: "degraded-data" as const };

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
  const fee = await readBasePoolFee(pool, nowMs);
  const candles = await readBaseHourlyCandles(pool, nowMs).catch(() => []);
  const closes = candles.map((candle) => ({ time: candle.time, close: candle.close }));
  const center = centerTickFromCloses(pool, state.tick, closes, nowSeconds);
  const spacing = pool.tickSpacing;
  const volume = complete.reduce((sum, day) => sum + day.volumeUsd, 0) / complete.length;
  const tvl = complete.reduce((sum, day) => sum + (day.tvlUsd ?? 0), 0) / complete.length;
  const published = publishedFromDays(saved.days, nowMs);
  const feeRate = feeRateFromPips(fee.feePips);
  const windowCandles = candlesInWindow(candles, nowSeconds, Math.min(complete.length, 7));
  const candleTicks = candleTickRange(pool, windowCandles);
  let bins: AprBin[] = [];
  let occupancySource: "hourly-candles" | "current-price" = "current-price";
  let unplacedVolumePct = 0;
  let liquidityOk = false;
  try {
    const liquidity = await readBasePoolLiquidity(pool, state.tick, candleTicks, nowMs);
    const occupancy = windowCandles.length > 0
      ? binVolumeShares(
        candlesToTickCandles(windowCandles, {
          decimalsA: pool.token0.decimals, decimalsB: pool.token1.decimals, feeRate,
          currentExactTick: state.tick, rebase: true,
        }),
        liquidity.bins, spacing,
      )
      : null;
    bins = buildAprBins(liquidity.bins, occupancy, volume, state.tick, spacing);
    occupancySource = occupancy ? "hourly-candles" : "current-price";
    unplacedVolumePct = occupancy ? occupancy.outsideShare * 100 : 0;
    liquidityOk = liquidity.bins.some((bin) => bin.liquidity > 0);
  } catch {
    liquidityOk = false;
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
    feeRate,
    lpFeeFraction: fee.lpFeeFraction,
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
      estimate: liquidityOk ? estimateRangeApr(inputs, band) : UNAVAILABLE,
    };
  });
  const sampleBase = {
    days: Math.min(complete.length, 7),
    dataDays: complete.length,
    volumeSource: "protocol-7d" as const,
    volumeProtocol: venue,
    occupancySource,
    candleCount: windowCandles.length,
    unplacedVolumePct,
    degraded: false,
    issues: [
      ...(liquidityOk ? [] : ["On-chain tick liquidity unavailable"]),
      ...(fee.delayed ? [`Pool fee delayed (${fee.source})`] : []),
    ],
  };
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
      feeRate,
      lpFeeFraction: fee.lpFeeFraction,
      tvlUsd: tvl,
    },
    model,
    sample: {
      ...sampleBase,
      confidence: sampleConfidence(sampleBase),
    },
    referenceCapitalUsd: RANGE_APR_REFERENCE_CAPITAL_USD,
    presets,
    sources: ["geckoterminal", "base-rpc"],
    published: { dayFeeApr: published.dayFeeApr, weekFeeApr: published.weekFeeApr },
  };
}

function candleTickRange(pool: BasePool, candles: readonly { low: number; high: number }[]): { lowTick?: number; highTick?: number } {
  if (!candles.length) return {};
  let low = Infinity;
  let high = -Infinity;
  for (const candle of candles) {
    low = Math.min(low, exactTickFromUiPrice(candle.low, pool.token0.decimals, pool.token1.decimals));
    high = Math.max(high, exactTickFromUiPrice(candle.high, pool.token0.decimals, pool.token1.decimals));
  }
  if (!Number.isFinite(low) || !Number.isFinite(high)) return {};
  return { lowTick: Math.floor(low), highTick: Math.ceil(high) };
}

function humanPrice(tick: number, pool: BasePool): number {
  const raw = Math.exp(tick * Math.log(1.0001)) * 10 ** (pool.token0.decimals - pool.token1.decimals);
  return Number.isFinite(raw) && raw > 0 ? raw : 0;
}
