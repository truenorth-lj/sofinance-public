"use client";

import { useEffect, useState } from "react";
import type { ListedPool, RangeSuggestion } from "@/lib/base-stock/types";
import type { WindowId } from "./base-demo-model";
import type { BaseDemoViewProps } from "./base-demo-view";

type PoolResponse = { pools?: ListedPool[]; error?: string };
type RangeResponse = RangeSuggestion & { error?: string };

/** The demo's read-only state: the pool list, the picked stock and pool, and the suggested range fetched for them. */
export function useBaseDemo(): BaseDemoViewProps {
  const [pools, setPools] = useState<ListedPool[]>([]);
  const [poolsError, setPoolsError] = useState<string | null>(null);
  const [loadingPools, setLoadingPools] = useState(true);
  const [token, setToken] = useState("");
  const [poolId, setPoolId] = useState("");
  const [window, setWindow] = useState<WindowId>("7d");
  const [range, setRange] = useState<RangeSuggestion | null>(null);
  const [rangeError, setRangeError] = useState<string | null>(null);
  const [loadingRange, setLoadingRange] = useState(false);
  const [customMin, setCustomMin] = useState("");
  const [customMax, setCustomMax] = useState("");
  const [applied, setApplied] = useState<{ priceMin: number; priceMax: number } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/base-stock/pools", { signal: controller.signal })
      .then(async (response) => {
        const body = await response.json() as PoolResponse;
        if (!response.ok || !body.pools) throw new Error(body.error ?? "Pool data is temporarily unavailable.");
        return body.pools;
      })
      .then((rows) => {
        setPools(rows);
        const first = [...rows].sort((left, right) => right.tvlUsd - left.tvlUsd)[0];
        if (first) {
          setToken(first.token);
          const same = rows.filter((pool) => pool.token === first.token);
          const usdc = same.filter((pool) => pool.quote === "USDC");
          const pick = [...(usdc.length ? usdc : same)].sort((left, right) => right.tvlUsd - left.tvlUsd)[0];
          if (pick) {
            setLoadingRange(true);
            setPoolId(pick.poolId);
          }
        }
        setPoolsError(null);
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setPoolsError("Pool data is temporarily unavailable.");
      })
      .finally(() => setLoadingPools(false));
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!poolId) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ poolId, window });
    if (applied) {
      params.set("priceMin", String(applied.priceMin));
      params.set("priceMax", String(applied.priceMax));
    }
    let active = true;
    fetch(`/api/base-stock/range?${params.toString()}`, { signal: controller.signal })
      .then(async (response) => {
        const body = await response.json() as RangeResponse;
        if (!response.ok) throw new Error(body.error ?? "Pool data is temporarily unavailable.");
        return body;
      })
      .then((body) => {
        if (!active) return;
        setRange(body);
        setRangeError(null);
      })
      .catch((error: unknown) => {
        if (!active || (error instanceof DOMException && error.name === "AbortError")) return;
        setRange(null);
        setRangeError(error instanceof Error && error.message && !/https?:/i.test(error.message) ? error.message : "Pool data is temporarily unavailable.");
      })
      .finally(() => {
        if (active) setLoadingRange(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [poolId, window, applied]);

  function chooseToken(next: string) {
    setToken(next);
    setApplied(null);
    setRange(null);
    const same = pools.filter((pool) => pool.token === next);
    const usdc = same.filter((pool) => pool.quote === "USDC");
    const pick = [...(usdc.length ? usdc : same)].sort((left, right) => right.tvlUsd - left.tvlUsd)[0];
    if (pick) setLoadingRange(true);
    setPoolId(pick?.poolId ?? "");
  }

  function checkRange() {
    const priceMin = Number(customMin);
    const priceMax = Number(customMax);
    if (!(priceMin > 0) || !(priceMax > priceMin)) {
      setRangeError("priceMin and priceMax must both be set, and priceMax must be above priceMin");
      return;
    }
    setLoadingRange(true);
    setApplied({ priceMin, priceMax });
  }

  return {
    pools,
    selectedToken: token,
    selectedPoolId: poolId,
    window,
    range,
    poolsError,
    rangeError,
    loadingPools,
    loadingRange,
    customMin,
    customMax,
    onToken: chooseToken,
    onPool: (id) => { setApplied(null); setLoadingRange(true); setPoolId(id); },
    onWindow: (next) => { setLoadingRange(true); setWindow(next); },
    onCustomMin: setCustomMin,
    onCustomMax: setCustomMax,
    onCheckRange: checkRange,
  };
}
