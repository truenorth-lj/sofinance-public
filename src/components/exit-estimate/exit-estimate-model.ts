import { EXIT_PREVIEW_UNSUPPORTED_STATUS } from "@sofinance/engine/exit-preview-support";

export type Exit = {
  status: string;
  error?: string;
  /** Plain-English explanation on a typed `unsupported` result. */
  message?: string;
  errorCode?: string;
  reason?: string;
  recoveryUSDCAtomic?: string;
  recoverySOLLamports?: string;
  networkAndPriorityLamports?: string | null;
  observedAt?: string;
  localExpiresAt?: string;
  remainingTokenDeltas?: string[];
  bytes?: number;
  executable?: boolean;
  sent?: boolean;
  received?: { mint: string; amountAtomic: string }[];
};

/** The client gives up on a stalled estimate well before the server's own 90s budget. */
export const EXIT_REQUEST_TIMEOUT_MS = 45_000;
/** Longest the automatic mode waits for the holder's NFT token account before offering a manual preview. */
export const ACCOUNT_WAIT_MS = 15_000;

export function oversizedExit(exit: Exit): boolean {
  return /exceeds 1232 bytes/i.test(exit.reason ?? exit.error ?? "");
}

export function jupiterQuoteError(message: string, code?: string): boolean {
  return code === "jupiter_unavailable" || /jupiter swap quotes are temporarily unavailable/i.test(message);
}

export function exitPreviewUrl(positionId: string, nftAccount: string | undefined): string {
  return `/api/lp-decision/exit-preview?positionId=${encodeURIComponent(positionId)}&convertRent=0${nftAccount ? `&nftAccount=${encodeURIComponent(nftAccount)}` : ""}`;
}

/** The error a failed exit-preview response becomes; its name carries the server's error code. */
export function exitPreviewFailure(body: Exit): Error {
  const message = typeof body.error === "string" && body.error ? body.error : "Public source is unavailable right now";
  const failure = new Error(message);
  if (typeof body.errorCode === "string") failure.name = body.errorCode;
  return failure;
}

/** Throws unless the body is a read-only exit preview whose verified amounts and expiry are present. */
export function assertReadOnlyExit(body: Exit): void {
  if (body.sent !== false || body.executable !== false) throw new Error("Read-only exit contract mismatch");
  if (
    body.status === "verified-preview" &&
    (!/^\d+$/.test(body.recoveryUSDCAtomic ?? "") ||
      !/^-?\d+$/.test(body.recoverySOLLamports ?? "") ||
      !Number.isFinite(Date.parse(body.localExpiresAt ?? "")))
  ) {
    throw new Error("Exit amounts or expiry are missing");
  }
}

/** What the estimate card shows: expiry, which button (if any), and whether the pool is unsupported. */
export function exitEstimateView(input: {
  exit: Exit | null;
  busy: boolean;
  error: string | null;
  now: number;
  autoExit: boolean;
  nftAccount: string | undefined;
  waitingForAccount: boolean;
  waitExpired: boolean;
  directUsdc: boolean;
}) {
  const { exit, busy, error, now, autoExit, nftAccount, waitingForAccount, waitExpired, directUsdc } = input;
  const expired = !!exit?.localExpiresAt && now >= Date.parse(exit.localExpiresAt);
  const waitingText = waitingForAccount && !waitExpired;
  const manualButton = !autoExit || (!nftAccount && !waitingText);
  const unsupported = directUsdc || exit?.status === EXIT_PREVIEW_UNSUPPORTED_STATUS;
  const showButton = !unsupported && Boolean(manualButton || (!busy && (error || expired || (exit && exit.status !== "verified-preview"))));
  return { expired, waitingText, manualButton, unsupported, showButton };
}
