"use client";
import { useEffect } from "react";
import { notifyPositionHistoryChange } from "@/lib/position-history-refresh";
import { captureGrowthEventOnce } from "@/lib/analytics/client";
import { GROWTH_EVENTS, openEventProperties } from "@/lib/analytics/events";
import { openOutcomeFailureProperties } from "@/lib/analytics/errors";
import type { useOpenAttempt } from "../../use-open-attempt";
import type { OpenPositionPair } from "./open-position-pair";

/**
 * Side effects of an open's outcome: a confirmed open refreshes position history for its NFT, and each attempt reports
 * open_position_succeeded or open_position_failed once per signature.
 */
export function useOpenOutcomeEvents(open: ReturnType<typeof useOpenAttempt>, pair: OpenPositionPair | null, wallet: string | undefined) {
  const confirmedMint = open.status === "confirmed" ? open.attempt?.nftMint ?? null : null;
  useEffect(() => {
    if (confirmedMint) notifyPositionHistoryChange(confirmedMint);
  }, [confirmedMint]);
  useEffect(() => {
    const attempt = open.attempt;
    if (!attempt) return;
    const properties = openEventProperties(pair, { wallet });
    if (open.status === "confirmed") {
      captureGrowthEventOnce(`open-ok:${attempt.signature}`, GROWTH_EVENTS.openSuccess, properties);
    } else if (open.status === "failed" || open.status === "expired") {
      captureGrowthEventOnce(`open-fail:${attempt.signature}`, GROWTH_EVENTS.openFailed, {
        ...properties,
        ...openOutcomeFailureProperties(open.status),
      });
    }
  }, [open.attempt, open.status, pair, wallet]);
}
