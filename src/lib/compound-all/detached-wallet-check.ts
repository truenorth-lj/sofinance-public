import { CHECKING_WINDOW_MS, TxNotLandedError, TxWalletCancelledError, type LandedOutcome } from "@/lib/tx-pipeline";
import type { RowOutcome } from "./runner";

/**
 * Compound all, Phase A: after a wallet error the pipeline has already started the on-chain lookup
 * (`error.landed`) and must not hold the runner for the 20 s foreground window. This waits up to
 * that window for a verdict, then:
 *   landed / failed-on-chain → `confirmLanded` (persist + confirm);
 *   not-landed → a definite rejected / failed outcome (a fresh transaction may be prepared later);
 *   still undecided → Couldn\'t send / unconfirmed, Skip only, never the same transaction again.
 * The same `error.landed` promise keeps running in the background (`watchCancelledSend`); a late
 * landing calls `onLateLanded` after `confirmLanded`.
 */
export const DETACHED_CHECK_UNCONFIRMED =
  "Your wallet returned an error, but this transaction may still be on Solana. We keep checking; this position will not be sent again.";

export type DetachedWalletCheckOptions = {
  confirmLanded: (signature: string) => Promise<RowOutcome>;
  /** Called only when the lookup lands after the 20 s window (the release promise has already settled). */
  onLateLanded?: (signature: string, outcome: RowOutcome) => void;
  windowMs?: number;
  sleep?: (ms: number) => Promise<void>;
};

const isSent = (outcome: LandedOutcome): outcome is { status: "landed" | "failed"; signature: string } =>
  outcome.status === "landed" || outcome.status === "failed";

/** Map a definite "not on chain" answer the same way a foreground check would. */
export function notLandedRowOutcome(error: TxWalletCancelledError): RowOutcome {
  const cause = new TxNotLandedError(error.walletRejected, error.cause);
  if (error.walletRejected) {
    return { status: "rejected", error: cause.message || error.message, retryable: true };
  }
  return { status: "failed", error: cause.message || error.message, retryable: true, notSigned: true };
}

export const unconfirmedDetachedOutcome = (): RowOutcome => ({
  status: "failed", error: DETACHED_CHECK_UNCONFIRMED, retryable: false, outcomeUnconfirmed: true, couldntSend: true,
});

export function beginDetachedWalletCheck(error: TxWalletCancelledError, options: DetachedWalletCheckOptions): Promise<RowOutcome> {
  const windowMs = options.windowMs ?? CHECKING_WINDOW_MS;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const lookup: Promise<LandedOutcome> = Promise.resolve(error.landed).catch((): LandedOutcome => ({ status: "unknown" }));
  let released = false;
  let handled = false;

  const confirm = async (signature: string): Promise<RowOutcome> => {
    if (handled) return unconfirmedDetachedOutcome();
    handled = true;
    return options.confirmLanded(signature);
  };

  void lookup.then(async (outcome) => {
    if (!released || handled || !isSent(outcome)) return;
    try {
      const settled = await confirm(outcome.signature);
      options.onLateLanded?.(outcome.signature, settled);
    } catch {
      /* watchCancelledSend still tracks the signature; the row stays unconfirmed */
    }
  }, () => undefined);

  return (async () => {
    const timeout = sleep(windowMs).then(() => "timeout" as const);
    const first = await Promise.race([lookup.then((outcome) => ({ outcome })), timeout]);
    if (first !== "timeout") {
      if (isSent(first.outcome)) return confirm(first.outcome.signature);
      if (first.outcome.status === "not-landed") { handled = true; released = true; return notLandedRowOutcome(error); }
    }
    released = true;
    return unconfirmedDetachedOutcome();
  })();
}
