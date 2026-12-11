import { useEffect, type Dispatch, type SetStateAction } from "react";
import { parseListedPositions } from "@/lib/position-performance-form";
import type { FetchedPositions } from "./position-performance-model";

/** Scans the connected wallet's CLMM positions (skipped when embedded) and stores the outcome through `setFetched`. */
export function useWalletPositionsScan(
  connectedAddress: string | undefined,
  embedded: boolean,
  setFetched: Dispatch<SetStateAction<FetchedPositions | null>>,
): void {
  useEffect(() => {
    if (!connectedAddress || embedded) return;
    const aborter = new AbortController();
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const response = await fetch(`/api/wallet?wallet=${encodeURIComponent(connectedAddress)}`, {
            cache: "no-store",
            signal: aborter.signal,
            headers: { Accept: "application/json" },
          });
          const body: unknown = await response.json();
          if (!response.ok) throw new Error("Wallet scan failed");
          if (aborter.signal.aborted) return;
          setFetched({
            wallet: connectedAddress,
            positions: parseListedPositions(body),
            status: "ready",
          });
        } catch {
          if (!aborter.signal.aborted) {
            setFetched({ wallet: connectedAddress, positions: [], status: "error" });
          }
        }
      })();
    }, 0);
    return () => {
      window.clearTimeout(timer);
      aborter.abort();
    };
  }, [connectedAddress, embedded, setFetched]);
}
