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
  const [state, setState] = useState<ClosedPositionsApiState>({
    data: null,
    loading: false,
    error: null,
  });

  useEffect(() => {
    if (!wallet) {
      setState({ data: null, loading: false, error: null });
      return;
    }

    let cancelled = false;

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
          console.error("Failed to fetch closed positions:", error);
          setState({
            data: [],
            loading: false,
            error: error.message,
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [wallet]);

  return state;
}
