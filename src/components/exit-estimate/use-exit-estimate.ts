import { useCallback, useEffect, useRef, useState } from "react";
import { DecisionSession } from "@/lib/lp-decision-session";
import { holdsUsdcDirectly } from "@sofinance/engine/exit-preview-support";
import {
  ACCOUNT_WAIT_MS,
  EXIT_REQUEST_TIMEOUT_MS,
  assertReadOnlyExit,
  exitEstimateView,
  exitPreviewFailure,
  exitPreviewUrl,
  type Exit,
} from "./exit-estimate-model";

type Args = {
  positionId: string;
  nftAccount: string | undefined;
  nftAccountPending: boolean;
  autoExit: boolean;
  poolMints: readonly string[] | undefined;
};

/**
 * State of the exit estimate card: one cancellable read-only preview request with a client-side timeout, the
 * expiry clock, the bounded wait for the holder's NFT account, and the automatic run.
 */
export function useExitEstimate({ positionId, nftAccount, nftAccountPending, autoExit, poolMints }: Args) {
  const [exit, setExit] = useState<Exit | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [waitExpired, setWaitExpired] = useState(false);
  const session = useRef(new DecisionSession());
  const exitTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearExitTimeout = () => {
    if (exitTimeout.current) clearTimeout(exitTimeout.current);
  };
  const cancel = () => {
    session.current.cancel();
    clearExitTimeout();
    setBusy(false);
    setExit(null);
    setError(autoExit ? "Exit estimate cancelled. You can retry." : null);
  };

  useEffect(() => {
    const value = session.current;
    return () => {
      value.cancel();
      if (exitTimeout.current) clearTimeout(exitTimeout.current);
    };
  }, [positionId, nftAccount]);

  useEffect(() => {
    if (!exit?.localExpiresAt) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [exit?.localExpiresAt]);

  const waitingForAccount = autoExit && !nftAccount && nftAccountPending;
  useEffect(() => {
    if (!waitingForAccount) return;
    const timer = setTimeout(() => setWaitExpired(true), ACCOUNT_WAIT_MS);
    return () => {
      clearTimeout(timer);
      setWaitExpired(false);
    };
  }, [waitingForAccount]);

  const run = useCallback(async () => {
    const job = session.current.begin();
    if (!job) return;
    setBusy(true);
    setError(null);
    setExit(null);
    exitTimeout.current = setTimeout(() => {
      if (!job.current()) return;
      session.current.cancel();
      setBusy(false);
      setError("Exit estimate timed out. Please retry in a moment.");
    }, EXIT_REQUEST_TIMEOUT_MS);
    try {
      const response = await fetch(exitPreviewUrl(positionId, nftAccount), { signal: job.signal });
      const body: Exit = await response.json();
      if (!job.current()) return;
      if (!response.ok) throw exitPreviewFailure(body);
      assertReadOnlyExit(body);
      setExit(body);
      setNow(Date.now());
    } catch (e) {
      if (job.current()) setError(e instanceof Error ? e.message : "Could not read the source");
    } finally {
      if (job.current()) {
        clearExitTimeout();
        setBusy(false);
      }
      job.finish();
    }
  }, [positionId, nftAccount]);

  const directUsdc = holdsUsdcDirectly(poolMints ?? []);
  useEffect(() => {
    if (!autoExit || !nftAccount || directUsdc) return;
    const timer = setTimeout(() => {
      setExit(null);
      setError(null);
      setBusy(false);
      void run();
    }, 0);
    return () => clearTimeout(timer);
  }, [autoExit, nftAccount, run, directUsdc]);

  const view = exitEstimateView({ exit, busy, error, now, autoExit, nftAccount, waitingForAccount, waitExpired, directUsdc });

  return { exit, busy, error, run, cancel, ...view };
}
