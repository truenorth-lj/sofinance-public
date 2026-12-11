"use client";
import { useEffect, useState, type RefObject } from "react";
import type { WalletDiscovery } from "@sofinance/engine/wallet-types";
import { BALANCES_REFRESH_EVENT } from "@/lib/tx-pipeline";
import { listOpenInputAssets, pickOpenInput } from "./open-input-assets";
import type { OpenPositionPair } from "./open-position-pair";

type ApiError = { error: string };

/**
 * The connected wallet's assets for the open form. Scans on wallet or pool change and picks the default input; re-reads
 * balances (only) when a transaction notice finishes. A wallet that changed mid-read is ignored.
 */
export function useOpenWalletDiscovery({ wallet, pair, walletRef, onPick, onError }: {
  wallet: string | undefined;
  pair: OpenPositionPair | null;
  walletRef: RefObject<string | undefined>;
  /** Called with the default input after a scan, or with null when the wallet disconnects. Must be stable. */
  onPick: (pick: { mint: string; kind: "native" | "token" } | null) => void;
  /** Must be stable. */
  onError: (message: string) => void;
}) {
  const [discovery, setDiscovery] = useState<WalletDiscovery | null>(null);
  useEffect(() => {
    if (!wallet) {
      const timer = window.setTimeout(() => {
        setDiscovery(null);
        onPick(null);
      }, 0);
      return () => window.clearTimeout(timer);
    }
    const aborter = new AbortController();
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const response = await fetch(`/api/wallet?wallet=${encodeURIComponent(wallet)}`, {
            cache: "no-store", signal: aborter.signal,
          });
          const data = await response.json() as WalletDiscovery | ApiError;
          if (!response.ok) throw new Error((data as ApiError).error);
          if (walletRef.current !== wallet) return;
          const found = data as WalletDiscovery;
          setDiscovery(found);
          const pick = pair ? pickOpenInput(listOpenInputAssets(found.assets, pair), pair) : null;
          if (pick) onPick(pick);
        } catch (caught) {
          if (!aborter.signal.aborted) {
            setDiscovery(null);
            onError(caught instanceof Error ? caught.message : "Wallet scan failed");
          }
        }
      })();
    }, 0);
    return () => {
      aborter.abort();
      window.clearTimeout(timer);
    };
    // walletRef, onPick and onError are stable: the scan restarts only for a new wallet or pool.
  }, [wallet, pair, walletRef, onPick, onError]);

  // A transaction notice finished (possibly after this modal's own send): re-read balances only.
  useEffect(() => {
    if (!wallet) return;
    const refresh = () => {
      void fetch(`/api/wallet?wallet=${encodeURIComponent(wallet)}`, { cache: "no-store" })
        .then(async (response) => response.ok ? await response.json() as WalletDiscovery : null)
        .then((found) => { if (found && walletRef.current === wallet) setDiscovery(found); })
        .catch(() => { /* The previous balances stay visible. */ });
    };
    window.addEventListener(BALANCES_REFRESH_EVENT, refresh);
    return () => window.removeEventListener(BALANCES_REFRESH_EVENT, refresh);
  }, [wallet, walletRef]);
  return discovery;
}
