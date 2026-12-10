import type { PendingSignPayload } from "@/lib/pending-sign-token";
import type { OpenPositionSummary } from "@sofinance/engine/open-types";
import { openEventProperties } from "@/lib/analytics/events";
import { shortAddress } from "@/lib/format/address";

/** Pure view model of the agent sign page (`/app/sign/[token]`): statuses, labels and visibility gates. */

/** Where loading the sign token stands. */
export type SignLoadStatus = "loading" | "expired" | "error" | "loaded";
/** Where signing and sending the prepared transaction stands. */
export type SignStepStatus = "idle" | "signing" | "checking" | "submitting" | "success";
/** The one status the page shows, combined from the load and sign steps and the connected wallet. */
export type SignPageStatus = "loading" | "expired" | "wallet-mismatch" | "ready" | "signing" | "checking" | "submitting" | "success" | "error";
/** The pipeline flow a sign-token kind sends as. */
type SignFlow = "add" | "withdraw" | "open" | "compound";

const short = shortAddress;

export function signPageStatus(loadStatus: SignLoadStatus, signStatus: SignStepStatus,
  payload: PendingSignPayload | null, wallet: string | undefined): SignPageStatus {
  if (loadStatus === "loading") return "loading";
  if (loadStatus === "expired") return "expired";
  if (loadStatus === "error") return "error";
  if (signStatus === "signing") return "signing";
  if (signStatus === "checking") return "checking";
  if (signStatus === "submitting") return "submitting";
  if (signStatus === "success") return "success";

  if (payload && wallet && wallet !== payload.wallet) return "wallet-mismatch";
  return "ready";
}

export function signStatusMessage(status: SignPageStatus, context: {
  payload: PendingSignPayload | null; connected: boolean; uncertain: string; error: string;
}): string {
  const { payload, connected, uncertain, error } = context;
  switch (status) {
    case "loading":
      return "Verifying sign token...";
    case "expired":
      return "This sign token has expired or is invalid. Sign tokens expire after 60-120 seconds.";
    case "wallet-mismatch":
      return `Wrong wallet connected. Please connect wallet ${payload ? short(payload.wallet) : ""}.`;
    case "ready":
      return connected
        ? "Review the transaction details below and sign to submit."
        : "Connect your wallet to continue.";
    case "signing":
      return "Waiting for wallet signature...";
    case "checking":
      return "Your wallet returned an error. Checking Solana before anything else...";
    case "submitting":
      return "Broadcasting transaction to Solana...";
    case "success":
      return uncertain || "Transaction submitted successfully! Redirecting to the app...";
    case "error":
      return error || "An error occurred";
  }
}

export function signKindLabel(kind: PendingSignPayload["kind"] | undefined): string {
  return kind === "add-liquidity"
    ? "Add Liquidity"
    : kind === "withdraw" ? "Withdraw"
    : kind === "open-position"
      ? "Open position"
      : "Compound";
}

export function signFlow(kind: PendingSignPayload["kind"]): SignFlow {
  return kind === "add-liquidity" ? "add" : kind === "withdraw" ? "withdraw"
    : kind === "open-position" ? "open" : "compound";
}

export function signSuccessTitle(flow: SignFlow): string {
  return flow === "add" ? "Liquidity added" : flow === "withdraw" ? "Withdrawal confirmed"
    : flow === "open" ? "Position opened" : "Compound confirmed";
}

/** The open-position summary a sign token carries (only meaningful for `kind: "open-position"`). */
export function signOpenSummary(payload: PendingSignPayload): OpenPositionSummary {
  return payload.submitArgs.summary as OpenPositionSummary;
}

/** Growth-event properties of an agent sign-link open. */
export function signOpenEventProperties(summary: OpenPositionSummary, wallet: string) {
  return openEventProperties({
    poolAddress: summary.poolId,
    symbolA: summary.quote.symbolA ?? "",
    symbolB: summary.quote.symbolB ?? "",
  }, { wallet, inputKind: summary.quote.inputKind, mcpSignLink: true });
}

/**
 * The block height the send stage checks against: the token's, else the prepared summary's.
 * Agent tokens may carry none, so an unusable value means "unbounded".
 */
export function signSendBlockHeight(tokenHeight: unknown, preparedSummary: unknown): number {
  const summaryBlockHeight = (preparedSummary as { lastValidBlockHeight?: unknown } | undefined)?.lastValidBlockHeight;
  const lastValidBlockHeight = Number(tokenHeight ?? summaryBlockHeight);
  return Number.isSafeInteger(lastValidBlockHeight) && lastValidBlockHeight > 0 ? lastValidBlockHeight : Number.MAX_SAFE_INTEGER;
}

function isSignBusy(status: SignPageStatus): boolean {
  return status === "signing" || status === "checking" || status === "submitting";
}

export function signBusyLabel(status: SignPageStatus): string {
  return status === "signing" ? "Signing..." : status === "checking" ? "Checking Solana..." : "Submitting...";
}

/** Everything the page renders that is derived rather than stored. */
type SignPageView = {
  status: SignPageStatus;
  statusMessage: string;
  kindLabel: string;
  showSign: boolean;
  showConnect: boolean;
  isBusy: boolean;
  verificationSignature: string;
};

export function signPageView(input: {
  loadStatus: SignLoadStatus; signStatus: SignStepStatus; payload: PendingSignPayload | null;
  wallet: string | undefined; connected: boolean; uncertain: string; error: string; signature: string;
  open: { attemptSignature: string | undefined; loaded: boolean; pending: boolean };
}): SignPageView {
  const { payload, wallet, connected, open } = input;
  const status = signPageStatus(input.loadStatus, input.signStatus, payload, wallet);
  return {
    status,
    statusMessage: signStatusMessage(status, { payload, connected, uncertain: input.uncertain, error: input.error }),
    kindLabel: signKindLabel(payload?.kind),
    showSign: status === "ready" && connected && wallet === payload?.wallet &&
      (payload?.kind !== "open-position" || open.loaded && !open.pending),
    showConnect: status === "ready" && !connected,
    isBusy: isSignBusy(status),
    verificationSignature: payload?.kind === "open-position" ? open.attemptSignature || input.signature : input.signature,
  };
}
