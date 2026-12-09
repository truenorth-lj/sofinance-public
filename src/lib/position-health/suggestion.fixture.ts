/** Deterministic closes and range-APR payload for the suggested-range tests (spacing 1, decimals 6/6, price 1 at tick 0). */
import { payloadFixture } from "@/lib/range-apr/payload.fixture";
import type { PoolRangeAprPayload } from "@/lib/range-apr/types";
import type { RangeSuggestionData } from "./suggest-range";

export const HOUR = 3_600;
export const NOW = Math.floor(Date.parse("2026-10-11T12:00:00Z") / 1000);
export const GRID = { decimalsA: 6, decimalsB: 6, tickSpacing: 1 };

/** Hourly closes, newest one hour before NOW, wobbling within +-4 ticks of 1, plus optional spike hours. */
export function closesFixture(count: number, options: { spikes?: number; endAgoHours?: number } = {}) {
  const out: { time: number; close: number }[] = [];
  for (let hourAgo = 1; hourAgo <= count; hourAgo++) {
    const wobble = (((hourAgo * 7) % 11) - 5) / 5; // -1 .. 1, centred
    const spike = hourAgo <= (options.spikes ?? 0) * 10 && hourAgo % 10 === 0;
    out.push({ time: NOW - (hourAgo + (options.endAgoHours ?? 0)) * HOUR, close: spike ? 1.2 : 1 + 0.0004 * wobble });
  }
  return out;
}

/** Flat payload with all volume in the bins around price 1 (concentrated), or spread across every bin. */
export function payloadFor(volume: "concentrated" | "spread", over: Partial<PoolRangeAprPayload> = {}): PoolRangeAprPayload {
  const base = payloadFixture();
  const bins = Array.from({ length: 41 }, (_, index) => {
    const tick = index - 20;
    return { tick, liquidity: 1e9, volumeUsd: volume === "spread" ? 50 : Math.abs(tick) <= 1 ? 500 : 0 };
  });
  return {
    ...base,
    fetchedAt: new Date(NOW * 1000).toISOString(),
    model: { ...base.model, bins, avgDailyVolumeUsd: bins.reduce((sum, bin) => sum + bin.volumeUsd, 0) },
    ...over,
  };
}

export function suggestionDataFixture(over: Partial<RangeSuggestionData> = {}): RangeSuggestionData {
  return { closes: closesFixture(240), payload: payloadFor("concentrated"), asOfSeconds: NOW, ...over };
}
