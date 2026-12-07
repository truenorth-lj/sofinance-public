import { useEffect, useState } from "react";
import type { ClosedPositionData } from "@/app/api/closed-positions/route";

export type ClosedPositionsApiState = {
  data: ClosedPositionData[] | null;
  loading: boolean;
  error: string | null;
};

/**
 * Fetches closed positions from the API for a given wallet.
 * Returns positions where closedAt is not null (truly closed, NFT burned).
 */
export function useClosedPositionsApi(wallet: string | null): ClosedPositionsApiState {
  const [state, setState] = useState<ClosedPositionsApiState>(() => ({
    data: null,
    loading: false,
    error: null,
  }));

  useEffect(() => {
    if (!wallet) {
      return;
    }

    let cancelled = false;

    // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional loading state update
    setState((prev) => ({ ...prev, loading: true, error: null }));

    fetch("/api/closed-positions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ wallet }),
    })
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        return res.json();
      })
      .then((json) => {
        if (!cancelled) {
          setState({
            data: json.closedPositions || [],
            loading: false,
            error: null,
          });
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setState({
            data: [],
            loading: false,
            error: error.message || "Failed to fetch",
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [wallet]);

  return wallet ? state : { data: null, loading: false, error: null };
}
