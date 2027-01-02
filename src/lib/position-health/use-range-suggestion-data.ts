"use client";

import { useEffect, useMemo, useState } from "react";
import { loadPoolRangeApr } from "@/components/range-apr/pool-range-apr-client";
import type { RangeAprProtocol } from "@/lib/dex/client";
import { loadHourlyClosesPayload } from "@/lib/range-apr/hourly-closes-client";
import type { UnifiedPosition } from "@/lib/unified-positions/model";
import { lookupPoolMetrics, type PoolMetricsCache } from "./portfolio-integration";
import type { RangeSuggestionData } from "./suggest-range";

/** The closes route takes only base58 addresses; anything else (an EVM pool id) has no Solana history to load. */
const SOLANA_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/** What to load for one out-of-range pool. */
type SuggestionTarget = {
  /** Pool address, the key of the loaded data. */
  pool: string;
  protocol: RangeAprProtocol;
  mintA: string;
  mintB: string;
  /** The pool is on the /api/rwa-pairs list, so its range-APR payload is the cron's saved snapshot. */
  rwaList: boolean;
};

/** Pool address of a position: its pool id without a `protocol:` prefix. */
export function suggestionPoolAddress(position: Pick<UnifiedPosition, "poolId">): string {
  const colon = position.poolId.lastIndexOf(":");
  return colon >= 0 ? position.poolId.slice(colon + 1) : position.poolId;
}

/**
 * One target per distinct pool that holds an open, out-of-range position with Solana addresses. In-range and closed
 * positions need no history, so a wallet with none of them loads nothing. Same four venues as the rest of the portfolio.
 */
export function suggestionTargets(
  positions: readonly UnifiedPosition[],
  metrics: PoolMetricsCache,
): SuggestionTarget[] {
  const targets = new Map<string, SuggestionTarget>();
  for (const position of positions) {
    if (position.liquidity === "0") continue;
    if (position.rangeStatus !== "above" && position.rangeStatus !== "below") continue;
    const mintA = position.tokenA.id;
    const mintB = position.tokenB.id;
    const pool = suggestionPoolAddress(position);
    if (![pool, mintA, mintB].every((address) => SOLANA_ADDRESS.test(address))) continue;
    targets.set(pool, {
      pool, protocol: position.source as RangeAprProtocol, mintA, mintB,
      rwaList: lookupPoolMetrics(metrics, position.poolId) !== undefined,
    });
  }
  return [...targets.values()];
}

/**
 * Loads 30-day closes and the saved range-APR payload for each out-of-range pool, once per pool, from the same
 * cached readers the Add form and pool cards use. Nothing here signs, and nothing calls a paid service: the closes
 * route and the range-APR route are cached and shared. A failed read leaves that part null, and the hint falls back
 * to the market-price suggestion. Waits for the pool-metrics cache, which tells which pools are listed.
 */
export function useRangeSuggestionData(
  positions: readonly UnifiedPosition[],
  metrics: PoolMetricsCache | null,
): ReadonlyMap<string, RangeSuggestionData> {
  const [loaded, setLoaded] = useState<ReadonlyMap<string, RangeSuggestionData>>(() => new Map());
  const targets = useMemo(() => (metrics ? suggestionTargets(positions, metrics) : []), [positions, metrics]);
  const signature = targets.map((target) => `${target.protocol}:${target.pool}:${target.mintA}:${target.mintB}:${target.rwaList}`).sort().join(",");

  useEffect(() => {
    let cancelled = false;
    for (const target of targets) {
      void Promise.all([
        loadHourlyClosesPayload(target.pool, target.mintA, target.mintB).catch(() => null),
        loadPoolRangeApr(target.pool, target.protocol, target.rwaList ? { rwaList: true } : undefined).catch(() => null),
      ]).then(([hourly, payload]) => {
        if (cancelled) return;
        setLoaded((previous) => new Map(previous).set(target.pool, {
          closes: hourly?.closes ?? null,
          payload,
          asOfSeconds: Math.floor(Date.now() / 1000),
          stale: hourly?.stale === true,
          degraded: hourly?.degraded === true,
          fetchedAt: hourly?.fetchedAt ?? null,
        }));
      });
    }
    return () => { cancelled = true; };
    // targets is derived from signature; re-running for the same pools would only re-read caches.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);

  return loaded;
}
