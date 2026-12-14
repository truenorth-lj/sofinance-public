/**
 * Apply backfilled TVL points to one pool's stored APR record without losing a concurrent cron write.
 *
 * Read the record, compute the new days, then save the days only if the row still has the `fetched_at` that was read
 * (conditional UPDATE). If a cron write landed in between, the save matches no row: re-read the fresh record, recompute
 * on top of it and try again, at most `maxAttempts` times. Nothing is written when the attempts run out.
 */
import { applyBackfill, type BackfilledTvl, type BaseAprDay } from "../days";
import type { BaseAprRecord } from "../apr-store";

export type ApplyStore = {
  read: (poolId: string) => Promise<BaseAprRecord | null>;
  /** True when exactly one row was updated; false when the row changed since it was read (or is gone). */
  saveDaysIfUnchanged: (poolId: string, expectedFetchedAt: string, days: readonly BaseAprDay[]) => Promise<boolean>;
};

export type ApplyPoolResult = {
  status: "missing" | "dry-run" | "nothing" | "saved" | "conflict";
  applied: number;
  /** Saves that found the row changed and were not written. */
  conflicts: number;
  attempts: number;
  days: BaseAprDay[];
  skipped: { time: number; reason: string }[];
};

export async function applyPoolBackfill(input: {
  poolId: string;
  points: readonly BackfilledTvl[];
  todayStart: number;
  feeRate: number;
  write: boolean;
  store: ApplyStore;
  maxAttempts?: number;
  /** Test hook: runs after the record is read and before the conditional save. */
  afterRead?: (attempt: number) => Promise<void>;
}): Promise<ApplyPoolResult> {
  const maxAttempts = Math.max(1, input.maxAttempts ?? 5);
  let conflicts = 0;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const record = await input.store.read(input.poolId);
    if (!record) return { status: "missing", applied: 0, conflicts, attempts: attempt, days: [], skipped: [] };
    const result = applyBackfill({ saved: record.days, points: input.points, todayStart: input.todayStart, feeRate: input.feeRate });
    const base = { applied: result.applied, conflicts, days: result.days, skipped: result.skipped };
    if (result.applied === 0) return { ...base, status: "nothing", attempts: attempt };
    if (!input.write) return { ...base, status: "dry-run", attempts: attempt };
    await input.afterRead?.(attempt);
    if (await input.store.saveDaysIfUnchanged(input.poolId, record.fetchedAt, result.days)) {
      return { ...base, status: "saved", attempts: attempt };
    }
    conflicts += 1;
  }
  return { status: "conflict", applied: 0, conflicts, attempts: maxAttempts, days: [], skipped: [] };
}
