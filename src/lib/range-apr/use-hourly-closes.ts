"use client";

import { useEffect, useState } from "react";
import type { HourlyClose } from "./historical-coverage";
import { hourlyClosesStatusNote, type HourlyClosesClientResult } from "./hourly-closes-client";

export type HourlyClosesState = HourlyClosesClientResult & { note: string | null };

/**
 * One read of the server's cached hourly closes. The browser never calls GeckoTerminal;
 * `/api/pool-hourly-closes` is the shared, cached response.
 */
export function useHourlyCloses(poolId: string | null, mintA: string | null, mintB: string | null, enabled: boolean): HourlyClosesState | null {
  const [state, setState] = useState<HourlyClosesState | null>(null);
  useEffect(() => {
    if (!enabled || !poolId || !mintA || !mintB) return;
    const aborter = new AbortController();
    const params = new URLSearchParams({ poolId, mintA, mintB });
    void fetch(`/api/pool-hourly-closes?${params}`, { signal: aborter.signal })
      .then((response) => response.ok ? response.json() : null)
      .then((body: { closes?: HourlyClose[]; fetchedAt?: string; stale?: boolean; degraded?: boolean } | null) => {
        if (!Array.isArray(body?.closes)) return;
        const next: HourlyClosesClientResult = {
          closes: body.closes.filter((candle) => candle && candle.close > 0),
          fetchedAt: typeof body.fetchedAt === "string" ? body.fetchedAt : null,
          stale: body.stale === true,
          degraded: body.degraded === true,
        };
        setState({ ...next, note: hourlyClosesStatusNote(next) });
      })
      .catch(() => {});
    return () => aborter.abort();
  }, [poolId, mintA, mintB, enabled]);
  return state;
}
