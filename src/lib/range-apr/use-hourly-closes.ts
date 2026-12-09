"use client";

import { useEffect, useState } from "react";
import type { HourlyClose } from "./historical-coverage";

/**
 * One read of the server's cached hourly closes. The browser never calls GeckoTerminal;
 * `/api/pool-hourly-closes` is the shared, cached response.
 */
export function useHourlyCloses(poolId: string | null, mintA: string | null, mintB: string | null, enabled: boolean): HourlyClose[] | null {
  const [closes, setCloses] = useState<HourlyClose[] | null>(null);
  useEffect(() => {
    if (!enabled || !poolId || !mintA || !mintB) return;
    const aborter = new AbortController();
    const params = new URLSearchParams({ poolId, mintA, mintB });
    void fetch(`/api/pool-hourly-closes?${params}`, { signal: aborter.signal })
      .then((response) => response.ok ? response.json() : null)
      .then((body: { closes?: HourlyClose[] } | null) => {
        if (Array.isArray(body?.closes)) setCloses(body.closes.filter((candle) => candle && candle.close > 0));
      })
      .catch(() => {});
    return () => aborter.abort();
  }, [poolId, mintA, mintB, enabled]);
  return closes;
}
