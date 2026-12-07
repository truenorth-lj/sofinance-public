"use client";

import { useEffect, useState } from "react";
import { buildPoolMetricsCache, type PoolMetricsCache } from "./portfolio-integration";
import type { RwaPairRow } from "@/lib/rwa-pairs";

type RwaPairsResponse = {
  pairs: RwaPairRow[];
  [key: string]: unknown;
};

/**
 * Fetch and cache pool metrics from /api/rwa-pairs for health checks.
 * Returns null while loading, empty Map on error.
 */
export function usePoolMetrics(): PoolMetricsCache | null {
  const [cache, setCache] = useState<PoolMetricsCache | null>(null);

  useEffect(() => {
    let mounted = true;

    async function fetchMetrics() {
      try {
        const response = await fetch("/api/rwa-pairs?minTvl=0&maxPages=10&sortBy=estimatedFeeApr");
        if (!response.ok) {
          if (mounted) setCache(new Map());
          return;
        }

        const data: RwaPairsResponse = await response.json();
        if (mounted && data.pairs && Array.isArray(data.pairs)) {
          setCache(buildPoolMetricsCache(data.pairs));
        } else {
          // Invalid response structure
          if (mounted) setCache(new Map());
        }
      } catch (error) {
        // On error, return empty cache (no health checks shown)
        if (mounted) setCache(new Map());
        // Silently fail - health checks are optional
        if (typeof console !== "undefined" && console.error) {
          console.error("[usePoolMetrics] Failed to fetch pool metrics:", error);
        }
      }
    }

    void fetchMetrics();

    return () => {
      mounted = false;
    };
  }, []);

  return cache;
}
