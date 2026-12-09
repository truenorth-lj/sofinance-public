"use client";

import { useEffect, useMemo, useState } from "react";
import { APR7D_OUTAGE, summarizeApr7d, withSnapshotFallback, type Apr7dState } from "@/lib/unified-pools/apr7d";
import { RANGE_APR_RETRY_DELAY_MS } from "@/lib/range-apr/retry-policy";
import type { UnifiedPool } from "@/lib/unified-pools/model";
import { loadPoolRangeApr, type RangeAprProtocol } from "../range-apr/pool-range-apr-client";
import { poolAprUnavailableReason } from "@/lib/unified-pools/apr-read-policy";
import { POOL_NOT_TRACKED_MESSAGE } from "@/lib/range-apr/not-clmm-pool";

export type { Apr7dState, AprFreshness } from "@/lib/unified-pools/apr7d";

/**
 * Estimated highest range APR (7-day average) for every pool in the list (Solana + RHC when the flag is on),
 * through the shared cached client (`pool-range-apr-client`), resolved with the same `highestRangeSummary`
 * the cards and the Create position modal use. `rwaListKeys`: keys of the pools listed by `/api/rwa-pairs`; its Meteora
 * pools (feed `meteora-dlmm-rwa-v1`) read their saved APR snapshot (see `rangeAprUrl`).
 *
 * A read that fails is tried once more after `RANGE_APR_RETRY_DELAY_MS` (once the client cache's remembered failure has expired). Until
 * it succeeds, a pool the server snapshot (`snapshotApr`: pool key to APR %) has a number for shows that number instead of "—".
 */
export function usePoolsApr7d(pools: readonly UnifiedPool[], refreshKey = 0,
  rwaListKeys?: ReadonlySet<string>, snapshotApr?: Readonly<Record<string, number>>): Record<string, Apr7dState> {
  const [settled, setSettled] = useState<Record<string, Apr7dState>>({});
  const wanted = useMemo(
    () => pools.filter((pool) => poolAprUnavailableReason(pool.chain) === null)
      .map((pool) => ({ key: pool.key, poolAddress: pool.poolAddress, protocol: pool.protocol as RangeAprProtocol,
        rwaList: rwaListKeys?.has(pool.key) ?? false })),
    [pools, rwaListKeys],
  );
  const wantedKey = wanted.map((entry) => (entry.rwaList ? `${entry.key}#rwa` : entry.key)).join(",");

  useEffect(() => {
    let cancelled = false;
    const timers: number[] = [];
    const load = (entry: (typeof wanted)[number], retriesLeft: number) => {
      (entry.rwaList ? loadPoolRangeApr(entry.poolAddress, entry.protocol, { rwaList: true })
        : loadPoolRangeApr(entry.poolAddress, entry.protocol)).then(
        (payload) => {
          if (cancelled) return;
          setSettled((previous) => ({ ...previous, [entry.key]: summarizeApr7d(payload, entry.protocol, Date.now()) }));
        },
        (error: unknown) => {
          if (cancelled) return;
          // A pool the server does not track says so (and is not asked again); anything else is an outage, tried once more.
          const notTracked = error instanceof Error && error.message === POOL_NOT_TRACKED_MESSAGE;
          const reason = notTracked ? POOL_NOT_TRACKED_MESSAGE : APR7D_OUTAGE;
          setSettled((previous) => ({ ...previous, [entry.key]: { status: "missing", reason } }));
          if (!notTracked && retriesLeft > 0) timers.push(window.setTimeout(() => { if (!cancelled) load(entry, retriesLeft - 1); }, RANGE_APR_RETRY_DELAY_MS));
        },
      );
    };
    timers.push(window.setTimeout(() => { for (const entry of wanted) load(entry, 1); }, 0));
    return () => { cancelled = true; for (const timer of timers) window.clearTimeout(timer); };
    // `wantedKey` stands for `wanted` (same pools → same requests).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantedKey, refreshKey]);

  return useMemo(() => {
    const out: Record<string, Apr7dState> = {};
    for (const pool of pools) {
      const unavailable = poolAprUnavailableReason(pool.chain);
      out[pool.key] = unavailable !== null
        ? { status: "missing", reason: unavailable }
        : withSnapshotFallback(settled[pool.key] ?? { status: "loading" }, snapshotApr?.[pool.key]);
    }
    return out;
  }, [pools, settled, snapshotApr]);
}
