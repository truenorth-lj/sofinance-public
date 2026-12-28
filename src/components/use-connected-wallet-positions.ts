"use client";

import { useEffect, useState } from "react";
import {
  activeConnectedPositions,
  scanConnectedWalletPositions,
  type ConnectedWalletPosition,
} from "@/lib/connected-wallet-positions";
import type { PositionsLoadState } from "@/lib/post-connect-guidance";

export type ConnectedWalletPositionsState = {
  loadState: PositionsLoadState;
  positions: ConnectedWalletPosition[];
  active: ConnectedWalletPosition[];
  error: string | null;
};

const IDLE: ConnectedWalletPositionsState = { loadState: "idle", positions: [], active: [], error: null };
const LOADING: ConnectedWalletPositionsState = { loadState: "loading", positions: [], active: [], error: null };

/** Scan the connected Solana wallet after connect. Stays `loading` until every source has answered. */
export function useConnectedWalletPositions(address: string | undefined, connected: boolean): ConnectedWalletPositionsState {
  const key = connected && address ? address : "";
  const [scan, setScan] = useState<{ key: string; state: ConnectedWalletPositionsState }>({ key: "", state: IDLE });

  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    void scanConnectedWalletPositions(key, { signal: controller.signal }).then((result) => {
      if (controller.signal.aborted) return;
      if (result.error) {
        setScan({ key, state: { loadState: "error", positions: [], active: [], error: result.error } });
        return;
      }
      setScan({
        key,
        state: {
          loadState: "ready",
          positions: result.positions,
          active: activeConnectedPositions(result.positions),
          error: null,
        },
      });
    });
    return () => controller.abort();
  }, [key]);

  if (!key) return IDLE;
  // A previous wallet's result must not count as this wallet's positions, and the first paint after
  // connect stays loading so the UI cannot flash a zero-position state.
  if (scan.key !== key) return LOADING;
  return scan.state;
}
