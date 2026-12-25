import { uiFor } from "@/lib/dex/ui";
import { OPEN_RANGE_UI_PRESETS } from "@sofinance/engine/open-range-presets";
import { highestRangeSummary } from "@/lib/range-apr/preset-list";
import { rangeAprPayload } from "@/lib/range-apr/display-policy";
export { poolLpFeesPerDayUsd } from "@/lib/range-apr/estimate-policy";
import type { PoolRangeAprPayload, VolumeSource } from "@/lib/range-apr/types";
import { aprSnapshotExpired, aprSnapshotLate } from "@/lib/rwa-freshness";
import { poolRankGroupOf, type RankGroupLookup, type UnifiedProtocol } from "./model";
import { hasTooFewDataDays } from "@/lib/min-data-days";

/** English `missing` reasons (the UI words them per locale from `degraded`). */
export const APR7D_MISSING_DEGRADED = "Not enough recent trading data for a 7-day estimate.";
export const APR7D_MISSING = "No 7-day estimate right now.";
/** The reason on a `missing` state when the estimate could not be loaded at all (an outage, not "no estimate"). */
export const APR7D_OUTAGE = "APR data is temporarily unavailable.";

/** When the pool's APR snapshot was taken, and whether its refresh is late or failed ("Data delayed"). */
export type AprFreshness = { snapshotAt: string; delayed: boolean };
export type Apr7dState =
  | { status: "loading" }
  | {
    status: "ready"; aprPct: number;
    /** The highest-APR candidate range, as the Create position modal names it ("Best"). */
    rangeLabel: string;
    /** Thin or patchy recent trading behind the estimate. */
    lowConfidence: boolean;
    /** Average daily volume behind the estimate (for the volume divergence note). */
    avgDailyVolumeUsd: number | null;
    /**
     * Where that volume came from. Absent on a server-snapshot stand-in (the number is shown, the source is not
     * known yet). GeckoTerminal attribution uses this and ignores Meteora / protocol totals.
     */
    volumeSource?: VolumeSource;
    /** Complete UTC days the volume average was taken over (the sample window, zeros included). */
    days: number;
    freshness?: AprFreshness;
    /**
     * The number is the server snapshot's (no range label, no volume): the live estimate is not loaded. Always paired
     * with `freshness.delayed` ("Data delayed").
     */
    snapshot?: true;
    /**
     * The number is the whole pool's fee APR, not a range estimate. Set when every range is capped,
     * unavailable, or anomalous, so the card does not recommend a Highest range.
     */
    poolWide?: true;
    /** Window of a pool-wide fallback: 7d when a week figure exists, otherwise 24h. */
    poolWideWindow?: "7d" | "24h";
  }
  /**
   * No complete UTC day in the volume window: no APR is shown ("Too new"). `days` is the window length (0).
   */
  | { status: "new"; days: number; freshness?: AprFreshness }
  | { status: "missing"; reason: string; degraded?: boolean; freshness?: AprFreshness };

/**
 * A ready state from the server snapshot's APR alone. It has no range or volume, so the card shows the number and leaves
 * the range blank until (or unless) the live estimate loads.
 */
export function snapshotAprState(aprPct: number, snapshotAt = ""): Extract<Apr7dState, { status: "ready" }> {
  return {
    status: "ready", aprPct, rangeLabel: "", lowConfidence: false, avgDailyVolumeUsd: null, days: 7, snapshot: true,
    // A snapshot number is not a live estimate, so it is always labelled "Data delayed". Its time is unknown here
    // (the snapshot map carries numbers only); an empty time gives the mark no tooltip.
    freshness: { snapshotAt, delayed: true },
  };
}

/**
 * When the live estimate failed to load (an outage, not a pool without an estimate), the server snapshot's number for
 * the pool stands in for it. Every other state, and a pool the snapshot has no number for, is returned as is.
 */
export function withSnapshotFallback(state: Apr7dState, savedAprPct: number | null | undefined): Apr7dState {
  if (state.status !== "missing" || state.reason !== APR7D_OUTAGE) return state;
  return typeof savedAprPct === "number" && Number.isFinite(savedAprPct) ? snapshotAprState(savedAprPct) : state;
}

/**
 * Days of data behind the traded-day count: the payload's `dataDays` (`countDataDays`, days with both
 * volume and TVL), or the sample's calendar days on a snapshot saved before it existed.
 */
export function cardDataDays(payload: PoolRangeAprPayload): number {
  const strict = payload.sample.dataDays;
  return typeof strict === "number" && Number.isFinite(strict) ? strict : payload.sample.days;
}

/**
 * Complete UTC days the volume average was taken over (`sample.days`): the length of the window, including
 * zero-volume days. The card labels a window shorter than 7 days and hides an estimate only when this is 0.
 */
export function cardWindowDays(payload: PoolRangeAprPayload): number {
  return payload.sample.days;
}

/**
 * One pool's estimated highest range APR (up to a 7-day average) from its range-APR payload, with the same
 * `highestRangeSummary` the cards and the Create position modal use. Pure, so `/pools` (client) and the
 * homepage snapshot (server) resolve the identical number from the identical payload.
 *
 * The APR is the best fitting range's, at the common $1,000 preview basis, held only to every fee the pool's LPs took (a
 * deposit can never collect more than all of them), so a thin $126 pool cannot show a range APR its fees never paid. It is
 * not held to the pool's average fee rate: a concentrated range collects above that average by design, so that cap
 * replaced the range's number on most cards (15 of 20 live pools on 2026-11-10).
 *
 */
export function summarizeApr7d(payload: PoolRangeAprPayload, protocol: UnifiedProtocol, nowMs: number): Exclude<Apr7dState, { status: "loading" }> {
  const expired = aprSnapshotExpired(payload, nowMs);
  const priced = !expired ? rangeAprPayload(payload) : null;
  const summary = priced ? highestRangeSummary(OPEN_RANGE_UI_PRESETS, priced) : null;
  // Product rule: the number stays, labelled "Data delayed", while the snapshot is under 48h old; past 48h it is
  // "—" (`aprSnapshotExpired`). "Data delayed": server `stale` (older than 26h, or computed from saved price history,
  // see `aprSnapshotDelayed`), a failed last refresh, or a snapshot this browser already sees as late (cached response).
  const freshness: AprFreshness | undefined = payload.freshness ? {
    snapshotAt: payload.freshness.snapshotAt,
    delayed: payload.freshness.stale || payload.freshness.lastAttemptStatus === "error" || expired || aprSnapshotLate(payload, nowMs),
  } : payload.sample.priceHistoryStale ? {
    // A live payload (Byreal, Orca, Meteora live routes) carries no `freshness`; a stand-in built from earlier good data
    // says so with `sample.priceHistoryStale`. Label it "Data delayed" too, timed at the data it stands in for.
    snapshotAt: payload.sample.priceHistoryStaleSince ?? payload.fetchedAt,
    delayed: true,
  } : undefined;
  const days = cardWindowDays(payload);
  if (!expired && Number.isFinite(days) && hasTooFewDataDays(days)) {
    return { status: "new", days, freshness };
  }
  if (!summary) {
    const poolWide = !expired && payload.sample.degraded !== true ? poolWideFeeApr(payload) : null;
    if (poolWide) {
      return {
        status: "ready", freshness, aprPct: poolWide.aprPct, days,
        rangeLabel: "",
        lowConfidence: payload.sample.confidence === "low",
        avgDailyVolumeUsd: Number.isFinite(payload.model?.avgDailyVolumeUsd) ? payload.model.avgDailyVolumeUsd : null,
        volumeSource: payload.sample.volumeSource,
        poolWide: true,
        poolWideWindow: poolWide.window,
      };
    }
    return {
      status: "missing", freshness, degraded: payload.sample.degraded,
      reason: payload.sample.degraded ? APR7D_MISSING_DEGRADED : APR7D_MISSING,
    };
  }
  const aprPct = summary.aprPct;
  return {
    status: "ready", freshness, aprPct, days,
    rangeLabel: uiFor(protocol).rangeApr?.rangeLabels?.[summary.id]
      ?? OPEN_RANGE_UI_PRESETS.find((preset) => preset.id === summary.id)?.label ?? summary.label,
    lowConfidence: payload.sample.confidence === "low",
    avgDailyVolumeUsd: Number.isFinite(payload.model?.avgDailyVolumeUsd) ? payload.model.avgDailyVolumeUsd : null,
    volumeSource: payload.sample.volumeSource,
  };
}

/** Whole-pool fee APR used when no uncapped range estimate can be recommended. */
export function poolWideFeeApr(payload: PoolRangeAprPayload): { aprPct: number; window: "7d" | "24h" } | null {
  const week = payload.published?.weekFeeApr;
  if (typeof week === "number" && Number.isFinite(week) && week >= 0) return { aprPct: week, window: "7d" };
  const day = payload.published?.dayFeeApr;
  if (typeof day === "number" && Number.isFinite(day) && day >= 0) return { aprPct: day, window: "24h" };
  const volume = payload.model?.avgDailyVolumeUsd;
  const tvl = payload.pool.tvlUsd;
  const feeRate = payload.pool.feeRate;
  const share = payload.pool.lpFeeFraction;
  if (typeof volume === "number" && volume >= 0 && typeof tvl === "number" && tvl > 0 && Number.isFinite(feeRate) && feeRate >= 0) {
    return { aprPct: (volume * feeRate * share * 365 / tvl) * 100, window: "7d" };
  }
  return null;
}

/** Rank groups for the list (`RankGroup`): Low TVL and Not supported yet. A short or missing APR no longer has its own group. */
export function rankGroupLookup(): RankGroupLookup {
  return poolRankGroupOf;
}
