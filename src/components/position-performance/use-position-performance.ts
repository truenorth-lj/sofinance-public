import { useCallback, useEffect, useRef, useState } from "react";
import { DecisionSession } from "@/lib/lp-decision-session";
import { resolveWalletField } from "@/lib/position-performance-form";
import {
  clearPositionHistoryRefresh,
  readPositionHistoryRefresh,
  subscribePositionHistoryRefresh,
} from "@/lib/position-history-refresh";
import { useLatest } from "../use-latest";
import { useTokenMetadata } from "../use-token-metadata";
import { useWalletConnection } from "../wallet-connection";
import type { PerformanceResponse } from "../position-performance-summary";
import {
  applyHistoryRefreshParams,
  decisionMintOf,
  listedPositionsOf,
  performanceContext,
  positionsStatusOf,
  resolvePositionSelection,
  type FetchedPositions,
  type LoadedPerformance,
  type PerformanceResultHandler,
  type PositionChoice,
} from "./position-performance-model";
import { useWalletPositionsScan } from "./use-wallet-positions-scan";

type Args = {
  initialMint: string;
  initialWallet: string;
  embedded: boolean;
  selectedMint: string | undefined;
  onResult: PerformanceResultHandler | undefined;
};

/**
 * State of the position performance panel: the wallet's listed positions, the chosen position, and the bounded
 * history-continuing performance read (cancelled when the position or wallet changes).
 */
export function usePositionPerformance({ initialMint, initialWallet, embedded, selectedMint, onResult }: Args) {
  const { address, connected, connect } = useWalletConnection();
  const connectedAddress = connected ? address : undefined;
  const [positionChoice, setPositionChoice] = useState<PositionChoice | null>(
    initialMint ? { value: initialMint, wallet: null } : null,
  );
  const [fetchedPositions, setFetchedPositions] = useState<FetchedPositions | null>(null);
  const [loadedData, setLoadedData] = useState<LoadedPerformance | null>(null);
  const lookup = useRef(new DecisionSession());
  const onResultRef = useLatest(onResult);
  const [error, setError] = useState<string | null>(null);
  const [loadingContext, setLoadingContext] = useState<string | null>(null);
  const walletField = resolveWalletField({
    urlWallet: initialWallet,
    connectedAddress,
    manualValue: null,
    ignoreUrl: false,
  });
  const wallet = walletField.value;
  const listedPositions = listedPositionsOf(fetchedPositions, connectedAddress);
  const { choiceIsCurrent, positionMint } = resolvePositionSelection({
    choice: positionChoice,
    connectedAddress,
    embedded,
    selectedMint,
    listedPositions,
  });
  const context = performanceContext(positionMint, wallet);
  const loading = loadingContext === context;
  const decisionMint = decisionMintOf(positionMint);
  const data = loadedData?.context === context ? loadedData.body : null;
  const autoLoadSharedPosition = embedded && !choiceIsCurrent && Boolean(decisionMint) && positionMint === selectedMint;
  useEffect(() => { const current = lookup.current; return () => current.cancel(); }, [context]);
  const changePositionMint = (value: string) => {
    lookup.current.cancel();
    setLoadedData(null);
    setLoadingContext(null);
    setError(null);
    setPositionChoice({ value, wallet: connectedAddress ?? null, sharedMint: selectedMint });
  };
  const positionMetadata = useTokenMetadata([...listedPositions.flatMap((item) => [item.mintA, item.mintB]), ...(data ? [data.mintA, data.mintB] : [])]);
  const positionsStatus = positionsStatusOf(fetchedPositions, connectedAddress);

  useWalletPositionsScan(connectedAddress, embedded, setFetchedPositions);

  const load = useCallback(async () => {
    const mint = positionMint.trim();
    if (!mint) {
      setError("Enter a position NFT mint");
      return;
    }
    const attempt = lookup.current.begin(); if (!attempt) return;
    setLoadingContext(context);
    setError(null);
    let last: PerformanceResponse | null = null;
    try {
      const params = new URLSearchParams({ positionMint: mint });
      if (wallet.trim()) params.set("wallet", wallet.trim());
      // Continue bounded initial history loading as part of this view, without a scheduler.
      for (let step = 0; step < 5; step++) {
        const refresh = readPositionHistoryRefresh(mint);
        applyHistoryRefreshParams(params, refresh);
        const response = await fetch(`/api/position-performance?${params}`, {
          signal: attempt.signal,
          headers: { Accept: "application/json" },
        });
        const body = (await response.json()) as PerformanceResponse & { error?: string };
        if (!attempt.current()) return;
        if (!response.ok) throw new Error(body.error || "Lookup failed");
        if (body.positionMint !== mint) throw new Error("Position response mismatch");
        if (refresh && (refresh.signatures.length ? body.historyFetch?.refreshSignaturesResolved === true : !body.truncated)) {
          clearPositionHistoryRefresh(mint, refresh.version);
        }
        setLoadedData({body, context});
        last = body;
        if (!body.truncated || !body.historyFetch?.canContinue) break;
      }
      if (last && attempt.current()) onResultRef.current?.(mint, { report: last, error: false });
    } catch (err) {
      if (attempt.current()) {
        setLoadedData(null); setError(err instanceof Error ? err.message : "Lookup failed");
        onResultRef.current?.(mint, { report: null, error: true });
      }
    } finally {
      if (attempt.current()) { attempt.finish(); setLoadingContext(null); }
    }
  }, [context, positionMint, wallet, onResultRef]);

  useEffect(() => subscribePositionHistoryRefresh(positionMint.trim(), () => {
    lookup.current.cancel();
    setLoadedData(null);
    void load();
  }), [positionMint, load]);

  useEffect(() => {
    if (!autoLoadSharedPosition) return;
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(timer);
  }, [autoLoadSharedPosition, load]);

  return {
    connectedAddress,
    connect,
    positionMint,
    listedPositions,
    positionsStatus,
    positionMetadata,
    data,
    error,
    loading,
    /** Any read in flight (not only this context's): the summary shows "loading remaining" while it runs. */
    loadingRemaining: Boolean(loadingContext),
    autoLoadSharedPosition,
    changePositionMint,
    load,
  };
}
