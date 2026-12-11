"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { useWalletConnection } from "@/components/wallet-connection";
import { useTxWallet } from "@/components/use-tx-wallet";
import { useOpenAttempt } from "@/components/use-open-attempt";
import type { PendingSignPayload } from "@/lib/pending-sign-token";
import { verifySignToken } from "@/lib/sign-page/sign-token-client";
import { signPageView, type SignLoadStatus, type SignStepStatus } from "@/lib/sign-page/sign-page-model";
import { submitSignPayload } from "./sign-submit";
import { useSignOpenOutcomeEvents } from "./use-sign-open-outcome-events";

/** State and effects of the agent sign page: load the token, track an open, sign and submit. */
export function useSignPage() {
  const params = useParams<{ token: string }>();
  const router = useRouter();
  const { address: wallet, connected, restoring, restoreStalled, connect, disconnect } = useWalletConnection();
  const txWallet = useTxWallet();

  const [payload, setPayload] = useState<PendingSignPayload | null>(null);
  const open = useOpenAttempt(payload?.kind === "open-position" ? wallet : undefined);
  useSignOpenOutcomeEvents(payload, open.attempt, open.status);

  const [loadStatus, setLoadStatus] = useState<SignLoadStatus>("loading");
  const [signStatus, setSignStatus] = useState<SignStepStatus>("idle");
  const [error, setError] = useState("");
  const [signature, setSignature] = useState("");
  const [uncertain, setUncertain] = useState("");

  const signToken = params.token;
  const identity = `${wallet ?? ""}:${signToken}`;
  const identityRef = useRef(identity);
  useLayoutEffect(() => { identityRef.current = identity; }, [identity]);

  const view = signPageView({
    loadStatus, signStatus, payload, wallet, connected, uncertain, error, signature,
    open: { attemptSignature: open.attempt?.signature, loaded: open.loaded, pending: open.pending },
  });

  useEffect(() => {
    if (!signToken) return;

    const load = async () => {
      try {
        const verified = await verifySignToken(signToken);

        if (!verified.ok) {
          setLoadStatus("expired");
          setError(verified.error);
          return;
        }

        setPayload(verified.payload);
        setLoadStatus("loaded");
      } catch (caught) {
        setLoadStatus("error");
        setError(caught instanceof Error ? caught.message : "Failed to verify sign token");
      }
    };

    void load();
  }, [signToken]);

  const handleSign = async () => {
    if (!payload || !wallet || wallet !== payload.wallet || !txWallet) return;
    if (payload.kind === "open-position" && (!open.loaded || open.pending)) return;
    await submitSignPayload({
      payload, wallet, txWallet, signToken, identity, identityRef,
      trackOpen: open.track,
      setSignStatus, setLoadStatus, setError, setUncertain, setSignature,
      redirectToPortfolio: () => { router.push("/app/portfolio"); },
    });
  };

  return {
    wallet, connected, restoring, restoreStalled, connect, disconnect,
    payload, open, view, handleSign,
    returnToApp: () => router.push("/app/portfolio"),
  };
}
