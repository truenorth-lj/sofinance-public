"use client";

import { useEffect, useState } from "react";
import type { AddLiquidityTx } from "@/lib/base-stock/add-liquidity";
import { STOCK_HOURS_HOOK } from "@/lib/base-stock/stock-hours-hook";
import type { ListedPool, RangeSuggestion } from "@/lib/base-stock/types";
import { signTestnetSteps } from "@/lib/base-stock/wallet-sign";
import type { WindowId } from "./base-demo-model";
import type { BaseDemoViewProps } from "./base-demo-view";

type PoolResponse = { pools?: ListedPool[]; error?: string };
type RangeResponse = RangeSuggestion & { error?: string };

/** Pool list, suggested range, and the unsigned Stock Hours Hook transaction. */
export function useBaseDemo(txBlocked = false): BaseDemoViewProps {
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
  const [mode, setMode] = useState<"listed" | "hook">("listed");
  const [recipient, setRecipient] = useState("");
  const [amount0, setAmount0] = useState("1000000000000000000");
  const [amount1, setAmount1] = useState("1000000000000000000");
  const [tickLower, setTickLower] = useState("-60");
  const [tickUpper, setTickUpper] = useState("60");
  const [unsigned, setUnsigned] = useState<AddLiquidityTx | null>(null);
  const [txError, setTxError] = useState<string | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [signing, setSigning] = useState(false);
  const [signNote, setSignNote] = useState<string | null>(null);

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

  async function prepare() {
    if (txBlocked) return;
    if (mode !== "hook") {
      setUnsigned(null);
      setTxError("Base mainnet transactions are not built. Use the Stock Hours Hook pool on Base Sepolia.");
      return;
    }
    setPreparing(true);
    setSignNote(null);
    try {
      const response = await fetch("/api/base-stock/tx", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          chainId: STOCK_HOURS_HOOK.chainId,
          poolId: STOCK_HOURS_HOOK.poolId,
          recipient,
          amount0,
          amount1,
          tickLower: Number(tickLower),
          tickUpper: Number(tickUpper),
        }),
      });
      const body = await response.json() as AddLiquidityTx & { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not prepare the transaction.");
      setUnsigned(body);
      setTxError(null);
    } catch (error) {
      setUnsigned(null);
      setTxError(error instanceof Error ? error.message : "Could not prepare the transaction.");
    } finally {
      setPreparing(false);
    }
  }

  async function sign() {
    if (!unsigned?.signable || unsigned.chainId !== 84532) return;
    setSigning(true);
    setSignNote(null);
    try {
      const hashes = await signTestnetSteps(unsigned.steps);
      setSignNote(`Wallet submitted ${hashes.length} Base Sepolia transaction${hashes.length === 1 ? "" : "s"}.`);
    } catch (error) {
      setSignNote(error instanceof Error ? error.message : "The wallet did not sign.");
    } finally {
      setSigning(false);
    }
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
    txBlocked,
    mode,
    unsigned,
    txError,
    recipient,
    amount0,
    amount1,
    tickLower,
    tickUpper,
    preparing,
    signing,
    signNote,
    onMode: (next) => { setMode(next); setUnsigned(null); setTxError(null); },
    onRecipient: setRecipient,
    onAmount0: setAmount0,
    onAmount1: setAmount1,
    onTickLower: setTickLower,
    onTickUpper: setTickUpper,
    onPrepare: () => { void prepare(); },
    onSign: () => { void sign(); },
  };
}
