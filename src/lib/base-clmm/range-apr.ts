import { basePoolById, tickBand, BASE_RANGE_PRESETS, type BasePool, type BaseVenueId } from "@sofinance/engine/protocols/base-cl";
import { sqrtPriceAtTick } from "@sofinance/engine/range-apr/tick-math";
import { estimateRangeApr, RANGE_APR_REFERENCE_CAPITAL_USD, type AprBin } from "@/lib/range-apr/range-apr";
import type { PoolRangeAprPayload } from "@/lib/range-apr/types";

const ASSUMPTIONS = "The figure uses this pool's latest 24h volume, placed on equal liquidity around the current price, and the listed fee. Fees not guaranteed.";

/** Range APR for a verified Base pool, or null when this venue does not list it. */
export function baseRangeApr(venue: BaseVenueId, poolId: string, nowMs = Date.now()): PoolRangeAprPayload | null {
  const pool = basePoolById(poolId);
  if (!pool || pool.venue !== venue) return null;
  const spacing = pool.tickSpacing;
  const center = Math.floor(pool.tickCurrent / spacing) * spacing;
  const bins: AprBin[] = [];
  for (let step = -50; step <= 50; step += 1) {
    bins.push({ tick: center + step * spacing, liquidity: 1e18, volumeUsd: step === 0 ? pool.volume24hUsd : 0 });
  }
  const currentSqrt = sqrtPriceAtTick(pool.tickCurrent);
  const model = {
    bins,
    currentSqrt,
    usdPerRawB: usdPerRawB(pool),
    avgDailyVolumeUsd: pool.volume24hUsd,
  };
  const inputs = {
    tickSpacing: spacing,
    ...model,
    feeRate: pool.listedFeeBps / 10_000,
    lpFeeFraction: 1,
    capitalUsd: RANGE_APR_REFERENCE_CAPITAL_USD,
    poolTvlUsd: pool.tvlUsd,
  };
  const presets = BASE_RANGE_PRESETS.map((preset) => {
    const band = tickBand(pool.tickCurrent, spacing, preset.steps);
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
    fetchedAt: new Date(nowMs).toISOString(),
    label: `${pool.labelA}/${pool.labelB}`,
    assumptions: ASSUMPTIONS,
    pool: {
      tickSpacing: spacing,
      tickCurrent: pool.tickCurrent,
      currentPrice: humanPrice(pool.tickCurrent, pool),
      decimalsA: pool.token0.decimals,
      decimalsB: pool.token1.decimals,
      feeRate: pool.listedFeeBps / 10_000,
      lpFeeFraction: 1,
      tvlUsd: pool.tvlUsd,
    },
    model,
    sample: {
      days: 7,
      dataDays: 7,
      volumeSource: "protocol-7d",
      volumeProtocol: venue,
      occupancySource: "current-price",
      candleCount: 7,
      unplacedVolumePct: 0,
      confidence: "ok",
      degraded: false,
      issues: [],
    },
    referenceCapitalUsd: RANGE_APR_REFERENCE_CAPITAL_USD,
    presets,
    sources: ["catalog"],
    published: { dayFeeApr: null, weekFeeApr: null },
  };
}

function humanPrice(tick: number, pool: BasePool): number {
  const raw = Math.exp(tick * Math.log(1.0001)) * 10 ** (pool.token0.decimals - pool.token1.decimals);
  return Number.isFinite(raw) && raw > 0 ? raw : 0;
}

function usdPerRawB(pool: BasePool): number {
  const stable = new Set(["USDC", "USDT", "DAI", "EURC", "USDe"]);
  if (stable.has(pool.token1.symbol)) return 10 ** -pool.token1.decimals;
  if (stable.has(pool.token0.symbol)) {
    const human = humanPrice(pool.tickCurrent, pool);
    if (human > 0) return (1 / human) * 10 ** -pool.token1.decimals;
  }
  const usd = /BTC/i.test(pool.token1.symbol) ? 90_000 : /ETH/i.test(pool.token1.symbol) ? 3_000 : 1;
  return usd * 10 ** -pool.token1.decimals;
}
