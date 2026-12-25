/**
 * Daily rows of the Base APR record, and the one merge that decides whose TVL a day keeps. No I/O, no env.
 *
 * Precedence for a day's TVL:
 *  1. a value the cron wrote (no `tvlSource`) is never replaced by a backfill, and a later cron value replaces a
 *     backfilled one;
 *  2. a backfilled value (`tvlSource` starts with "backfill:") is kept until the cron writes that day;
 *  3. a day with no TVL stays a gap until one of the two supplies it. Nothing is inferred from volume or from another day.
 */
import { feeAprPct } from "@sofinance/engine/fee-apr";

/** Every backfilled TVL carries a `tvlSource` that starts with this prefix; the cron never sets `tvlSource`. */
export const TVL_BACKFILL_PREFIX = "backfill:";

export type BaseAprDay = {
  time: number;
  volumeUsd: number;
  tvlUsd: number | null;
  aprPct: number | null;
  /** Where `tvlUsd` came from when it is not the cron's own market read, e.g. "backfill:rpc-archive-v1". */
  tvlSource?: string;
  /** Pool fee observed on this UTC day, in pips. Older days keep this instead of taking today's fee. */
  feePips?: number;
  /** Aerodrome unstaked-fee cut observed on this UTC day, in pips. */
  unstakedFeePips?: number | null;
};

export const isBackfilledDay = (day: Pick<BaseAprDay, "tvlSource"> | undefined): boolean =>
  typeof day?.tvlSource === "string" && day.tvlSource.startsWith(TVL_BACKFILL_PREFIX);

export function feeApr(volumeUsd: number, tvlUsd: number | null, feeRate: number): number | null {
  if (tvlUsd === null || tvlUsd <= 0 || !Number.isFinite(feeRate) || feeRate < 0) return null;
  return feeAprPct(volumeUsd * feeRate, tvlUsd);
}

/**
 * Merge one cron run into the saved days. `liveTvlUsd` is the market TVL of the run and only belongs to
 * `todayStart`: older days never take it.
 */
export function mergeCronDays(input: {
  saved: readonly BaseAprDay[];
  volumes: readonly { time: number; volumeUsd: number }[];
  todayStart: number;
  liveTvlUsd: number;
  feeRate: number;
  feePips?: number;
  /** Share of the swap fee an LP keeps after Aerodrome `unstakedFee`. Defaults to 1. */
  lpFeeFraction?: number;
  unstakedFeePips?: number | null;
}): BaseAprDay[] {
  const byTime = new Map<number, BaseAprDay>();
  for (const day of input.saved) byTime.set(day.time, { ...day });
  const liveShare = typeof input.lpFeeFraction === "number" && Number.isFinite(input.lpFeeFraction) ? input.lpFeeFraction : 1;
  for (const volume of input.volumes) {
    const existing = byTime.get(volume.time);
    const live = volume.time === input.todayStart ? input.liveTvlUsd : null;
    const keepExisting = typeof existing?.tvlUsd === "number" && !(isBackfilledDay(existing) && live !== null);
    const tvlUsd = keepExisting ? existing!.tvlUsd : live;
    const recordedPips = typeof existing?.feePips === "number" && Number.isFinite(existing.feePips) ? existing.feePips : undefined;
    const today = volume.time === input.todayStart;
    const feePips = today ? (input.feePips ?? recordedPips) : recordedPips;
    const recordedUnstaked = existing && "unstakedFeePips" in existing ? existing.unstakedFeePips : undefined;
    const unstakedFeePips = today ? (input.unstakedFeePips ?? recordedUnstaked) : recordedUnstaked;
    const share = typeof unstakedFeePips === "number" && unstakedFeePips > 0
      ? Math.min(1, Math.max(0, 1 - unstakedFeePips / 1_000_000))
      : (today ? liveShare : 1);
    const feeRate = typeof feePips === "number" ? (feePips / 1_000_000) * share : input.feeRate;
    const row: BaseAprDay = {
      time: volume.time, volumeUsd: volume.volumeUsd, tvlUsd, aprPct: feeApr(volume.volumeUsd, tvlUsd, feeRate),
    };
    if (typeof feePips === "number") row.feePips = feePips;
    if (unstakedFeePips !== undefined) row.unstakedFeePips = unstakedFeePips;
    if (keepExisting && existing?.tvlSource) row.tvlSource = existing.tvlSource;
    byTime.set(volume.time, row);
  }
  return [...byTime.values()].sort((left, right) => left.time - right.time);
}

export type BackfilledTvl = { time: number; tvlUsd: number; source: string };

/**
 * Apply backfilled TVL to the saved days. Only a complete past day that already has a volume row and no cron TVL
 * takes a value; a day the cron wrote is left alone, and a day of this backfill may be refreshed by a rerun.
 */
export function applyBackfill(input: {
  saved: readonly BaseAprDay[];
  points: readonly BackfilledTvl[];
  todayStart: number;
  feeRate: number;
}): { days: BaseAprDay[]; applied: number; skipped: { time: number; reason: string }[] } {
  const points = new Map(input.points.map((point) => [point.time, point]));
  const skipped: { time: number; reason: string }[] = [];
  let applied = 0;
  const days = input.saved.map((day) => {
    const point = points.get(day.time);
    if (!point) return { ...day };
    points.delete(day.time);
    if (day.time >= input.todayStart) { skipped.push({ time: day.time, reason: "incomplete day" }); return { ...day }; }
    if (typeof day.tvlUsd === "number" && !isBackfilledDay(day)) { skipped.push({ time: day.time, reason: "cron TVL kept" }); return { ...day }; }
    if (!Number.isFinite(point.tvlUsd) || point.tvlUsd <= 0) { skipped.push({ time: day.time, reason: "invalid TVL" }); return { ...day }; }
    if (!point.source.startsWith(TVL_BACKFILL_PREFIX)) { skipped.push({ time: day.time, reason: "untagged source" }); return { ...day }; }
    applied += 1;
    const share = typeof day.unstakedFeePips === "number" && day.unstakedFeePips > 0
      ? Math.min(1, Math.max(0, 1 - day.unstakedFeePips / 1_000_000)) : 1;
    const feeRate = typeof day.feePips === "number" ? (day.feePips / 1_000_000) * share : input.feeRate;
    return { ...day, tvlUsd: point.tvlUsd, aprPct: feeApr(day.volumeUsd, point.tvlUsd, feeRate), tvlSource: point.source };
  });
  for (const time of points.keys()) skipped.push({ time, reason: "no volume row" });
  return { days, applied, skipped };
}
