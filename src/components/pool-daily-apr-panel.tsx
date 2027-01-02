"use client";

import { useEffect, useState } from "react";
import { AprLineChart, type AprChartSeries } from "./apr-chart";
import type { DailyAprPoint } from "../lib/apr-series";
import { GeckoTerminalAttribution } from "./gecko-terminal-attribution";
import { dailySeriesUsesGeckoTerminal } from "@/lib/gecko-attribution";

type PoolDailyAprResponse = {
  poolId: string;
  label: string;
  assumptions: string;
  feeRate: number | null;
  published: {
    dayFeeApr: number | null;
    weekFeeApr: number | null;
    monthFeeApr: number | null;
  };
  points: DailyAprPoint[];
  sources: string[];
  fetchedAt: string;
  stale?: boolean;
  degraded?: string;
  error?: string;
};

type OverlayAprPoint = {
  time: number;
  date: string;
  value: number | null;
};

async function loadPoolDailyApr(poolId: string, signal?: AbortSignal): Promise<PoolDailyAprResponse> {
  const response = await fetch(`/api/pool-daily-apr?poolId=${encodeURIComponent(poolId)}`, {
    signal,
    headers: { Accept: "application/json" },
  });
  const body = (await response.json()) as PoolDailyAprResponse & { error?: string };
  if (!response.ok) throw new Error(body.error || "Failed to load pool daily APR");
  return body;
}

export function PoolDailyAprChart({
  poolId,
  overlay,
  nowSeconds,
}: {
  poolId: string;
  overlay?: { label: string; assumptions?: string; points: OverlayAprPoint[] };
  nowSeconds?: number;
}) {
  const [data, setData] = useState<PoolDailyAprResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fetchedAtSeconds = data ? Math.floor(new Date(data.fetchedAt).getTime() / 1000) : 0;
  const evaluatedAt = nowSeconds ?? fetchedAtSeconds;

  useEffect(() => {
    const aborter = new AbortController();
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const next = await loadPoolDailyApr(poolId, aborter.signal);
          if (!aborter.signal.aborted) {
            setData(next);
            setError(null);
          }
        } catch (err) {
          if (!aborter.signal.aborted) {
            setData(null);
            setError(err instanceof Error ? err.message : "Failed to load pool daily APR");
          }
        }
      })();
    }, 0);
    return () => {
      window.clearTimeout(timer);
      aborter.abort();
    };
  }, [poolId]);

  const series: AprChartSeries[] = [];
  if (data) {
    series.push({
      id: "pool",
      label: data.label,
      stroke: "#e5e5e5",
      points: data.points.map((point) => ({ time: point.time, date: point.date, value: point.aprPct })),
    });
  }
  if (overlay && overlay.points.some((point) => point.value !== null)) {
    series.push({
      id: "position",
      label: overlay.label,
      stroke: "#a3a3a3",
      fillDots: true,
      points: overlay.points,
    });
  }

  // Raydium's 30-day feeApr is not shown (PM 2026-11-04): only the 7d vendor window stays next to the daily series.
  const published = data && data.published.weekFeeApr !== null ? `Raydium 7d feeApr ${data.published.weekFeeApr.toFixed(2)}%` : "";
  const emptySeries = Boolean(data && data.points.every((point) => point.aprPct === null));
  const unavailableNote = data && (data.degraded || data.stale) && (emptySeries || data.points.length === 0)
    ? `Temporarily unavailable. Data as of ${data.fetchedAt}.`
    : data && (data.degraded || data.stale)
      ? `Data as of ${data.fetchedAt}.`
      : null;

  return (
    <div className="space-y-2">
      {error && (
        <p className="rounded-2xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-smoke" role="status">
          {error}
        </p>
      )}
      {unavailableNote ? (
        <p className="rounded-2xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-smoke" role="status" data-testid="daily-apr-stale">
          {unavailableNote}
        </p>
      ) : null}
      <AprLineChart
        title="Est. daily fee APR"
        subtitle="Estimated pool trading-fee APR by day. LP share after the protocol fee. Not a prediction."
        series={series}
        nowSeconds={evaluatedAt}
        emptyLabel={unavailableNote ?? (data ? "No daily volume/TVL pair in this range." : "Loading pool daily APR…")}
      />
      {data && dailySeriesUsesGeckoTerminal(data.sources) && data.points.some((point) => point.aprPct !== null) ? (
        <GeckoTerminalAttribution />
      ) : null}
      <details className="rounded-2xl border border-white/10 p-3 text-xs leading-5 text-smoke">
        <summary className="cursor-pointer font-semibold">Details: daily APR data sources</summary>
        <p className="mt-3">{[
          data?.assumptions ?? "Estimated pool fee APR from public daily volume and TVL. Missing days are gaps.",
          overlay?.assumptions,
          published ? `Vendor windows (not the daily series): ${published}.` : null,
        ]
          .filter(Boolean)
          .join(" ")}</p>
      </details>
    </div>
  );
}
