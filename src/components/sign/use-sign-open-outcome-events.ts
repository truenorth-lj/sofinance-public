import { useEffect } from "react";
import type { useOpenAttempt } from "@/components/use-open-attempt";
import type { PendingSignPayload } from "@/lib/pending-sign-token";
import { captureGrowthEventOnce } from "@/lib/analytics/client";
import { openOutcomeFailureProperties } from "@/lib/analytics/errors";
import { GROWTH_EVENTS } from "@/lib/analytics/events";
import { signOpenEventProperties, signOpenSummary } from "@/lib/sign-page/sign-page-model";

type OpenAttemptState = ReturnType<typeof useOpenAttempt>;

/** Reports a tracked sign-link open's outcome once per signature (success, or failed/expired). */
export function useSignOpenOutcomeEvents(payload: PendingSignPayload | null, attempt: OpenAttemptState["attempt"], status: OpenAttemptState["status"]) {
  useEffect(() => {
    if (payload?.kind !== "open-position" || !attempt) return;
    const summary = signOpenSummary(payload);
    const properties = signOpenEventProperties(summary, summary.wallet);
    if (status === "confirmed") {
      captureGrowthEventOnce(`open-ok:${attempt.signature}`, GROWTH_EVENTS.openSuccess, properties);
    } else if (status === "failed" || status === "expired") {
      captureGrowthEventOnce(`open-fail:${attempt.signature}`, GROWTH_EVENTS.openFailed, {
        ...properties,
        ...openOutcomeFailureProperties(status),
      });
    }
  }, [attempt, status, payload]);
}
