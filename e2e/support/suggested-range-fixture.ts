/**
 * Hermetic stand-ins for the two cached reads behind the suggested-range hint: the server's hourly closes
 * (GeckoTerminal, token currency, oriented B per A) and a saved range-APR payload. Both are for a tick-spacing-1 pool with
 * 6 and 6 decimals, where price 1 is tick 0. Nothing here calls a real host.
 *
 * Closes: 720 hourly closes wobbling +-10 ticks around 1, plus a one-hour 1.08 spike about every 97 hours. The spikes move
 * the 30-day average to about 1.0007 and leave the median at 1, which is the reason the hint centres on the median.
 */
export const SUGGESTED_RANGE_MARKET = 1.0006;

/** The optional `center` moves the whole series (the 1.0006 market price then sits outside the history's bands). */
export function suggestedRangeCloses(nowSeconds = Math.floor(Date.now() / 1000), center = 1) {
  const closes: { time: number; close: number }[] = [];
  for (let hourAgo = 1; hourAgo <= 720; hourAgo++) {
    const wobble = (((hourAgo * 7) % 11) - 5) / 5;
    closes.push({ time: nowSeconds - hourAgo * 3_600, close: hourAgo % 97 === 0 ? 1.08 * center : center + 0.001 * wobble });
  }
  return closes;
}

export function suggestedRangePayload(poolId: string, nowMs = Date.now(), degraded = false) {
  const bins = Array.from({ length: 121 }, (_, index) => {
    const tick = index - 60;
    return { tick, liquidity: 1e12, volumeUsd: Math.round(2_000 * Math.exp(-((tick / 8) ** 2))) };
  });
  return {
    poolId, fetchedAt: new Date(nowMs).toISOString(), label: "Est. fee APR", assumptions: "",
    pool: { tickSpacing: 1, tickCurrent: 6, currentPrice: SUGGESTED_RANGE_MARKET, decimalsA: 6, decimalsB: 6, feeRate: 0.0005, lpFeeFraction: 0.84, tvlUsd: 1_000_000 },
    model: { bins, currentSqrt: Math.sqrt(SUGGESTED_RANGE_MARKET), usdPerRawB: 1e-6, avgDailyVolumeUsd: bins.reduce((sum, bin) => sum + bin.volumeUsd, 0) },
    sample: { days: 7, volumeSource: "geckoterminal-daily", occupancySource: "hourly-candles", candleCount: 168, unplacedVolumePct: 0, confidence: degraded ? "low" : "ok", degraded, issues: degraded ? ["GeckoTerminal hourly candles: Upstream request failed (429)"] : [] },
    referenceCapitalUsd: 100, presets: [], sources: [], published: { dayFeeApr: null, weekFeeApr: null },
  };
}
