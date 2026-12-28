import "@/lib/engine-host";
import "server-only";

import { CompoundSendError, publicErrorCode, sanitizePublicError } from "./public-error";
import { isAvailabilityErrorCode, isUpstreamRelayPending, UPSTREAM_UNAVAILABLE_MESSAGE, upstreamQuotePath, upstreamUnavailable } from "./upstream-errors";
import { SelectedNoRouteError } from "./selected-no-route";
import { AmountTooSmallError, SmallLegMovesPriceError } from "./selected-amount-error";
import { captureApiRouteError, captureMissingFeeAtaWarning, shouldCaptureApiError } from "./sentry/capture";
import { logSafeError } from "./safe-error-log";
import { isMissingFeeAtaError, type MissingFeeAtaReport } from "./missing-fee-ata";
import { NO_STORE_HEADERS } from "@/lib/http/no-store";
import { DexError } from "./dex/errors";

/** Selected upstream failures are availability errors, not invalid user input. */
export function selectedApiError(error: unknown, fallback: string, extra?: ApiErrorExtra) {
  // The browser asked for a deposit token the DEX does not take: 422 like the generic DEX routes (`STATUS` in api/dex/[dex]/[op]).
  if (error instanceof DexError && (error.code === "INPUT_TOKEN_UNSUPPORTED" || error.code === "SIMULATION_REJECTED" || error.code === "INSUFFICIENT_FUNDS")) {
    return apiError(error, fallback, 422, extra);
  }
  if (isMissingFeeAtaError(error)) return apiError(error, fallback, 422, extra);
  const unavailable = upstreamUnavailable(error);
  if (!unavailable) return apiError(error, fallback);
  if (shouldCaptureApiError(error, 503)) {
    captureApiRouteError(error, { fallback, status: 503, quotePath: upstreamQuotePath() });
  }
  const { limited, retryAfterMs } = unavailable;
  return Response.json({ error: limited ? "Jupiter rate limit reached. Please retry later." : UPSTREAM_UNAVAILABLE_MESSAGE,
    code: limited ? "jupiter_rate_limited" : "jupiter_unavailable",
    ...(retryAfterMs !== null ? { retryAfterMs } : {}),
  }, { status: 503, headers: { ...NO_STORE_HEADERS, ...(retryAfterMs !== null ? { "Retry-After": String(Math.ceil(retryAfterMs / 1000)) } : {}),
  } });
}

type ApiErrorExtra = {
  sent?: boolean;
  route?: string;
  request?: { url: string };
  /** Transaction route: tag 5xx reports with the send outcome. 4xx is never reported. */
  transaction?: boolean;
  mint?: string;
  op?: string;
  venue?: string;
};

function missingFeeAtaReport(extra?: ApiErrorExtra): MissingFeeAtaReport {
  return { mint: extra?.mint, route: extra?.route, op: extra?.op, venue: extra?.venue };
}

/** The public body of an error response. */
type ApiErrorBody = { error: string; sent?: boolean; code?: string; inputMint?: string; outputMint?: string;
  minimumInput?: string; majorityMint?: string };

/** The no-store JSON error response a route returns for `error` (see {@link apiErrorBody}). */
export function apiError(error: unknown, fallback: string, status = 400, extra?: ApiErrorExtra) {
  const resolved = isMissingFeeAtaError(error) ? 422 : status;
  return Response.json(apiErrorBody(error, fallback, resolved, extra), { status: resolved, headers: NO_STORE_HEADERS });
}

/**
 * Reports `error` (5xx to Sentry, every one to the safe log) and returns the public body {@link apiError} sends, for a
 * route that filters the body further before responding. Rethrows the Jupiter relay round-trip.
 */
export function apiErrorBody(error: unknown, fallback: string, status = 400, extra?: ApiErrorExtra): ApiErrorBody {
  // Expected 409 protocol step: the browser still needs to fetch Jupiter. Do not
  // log it as a route failure — `withJupiterRelay` turns this into `jupiter_relay_needed`.
  if (isUpstreamRelayPending(error)) throw error;
  const transaction = extra?.transaction === true;
  if (shouldCaptureApiError(error, status)) {
    const sentFlag = extra?.sent === false || error instanceof CompoundSendError && error.sent === false ? false : undefined;
    captureApiRouteError(error, {
      fallback, route: extra?.route, request: extra?.request, status,
      quotePath: upstreamQuotePath(),
      ...(transaction ? { transaction: true, sent: sentFlag } : {}),
    });
  }
  if (isMissingFeeAtaError(error)) captureMissingFeeAtaWarning(missingFeeAtaReport(extra));
  else logSafeError(fallback, error);
  const source = error instanceof CompoundSendError && error.cause !== undefined ? error.cause : error;
  const body: ApiErrorBody = { error: sanitizePublicError(source, fallback) };
  const code = publicErrorCode(source);
  if (code && !isAvailabilityErrorCode(code)) body.code = code;
  if (source instanceof SelectedNoRouteError) {
    body.inputMint = source.inputMint;
    body.outputMint = source.outputMint;
  }
  if (source instanceof AmountTooSmallError && source.detail) {
    body.outputMint = source.detail.minorityMint;
    body.minimumInput = source.detail.minimumInput;
    if (source.detail.majorityMint) body.majorityMint = source.detail.majorityMint;
  }
  if (source instanceof SmallLegMovesPriceError) {
    body.outputMint = source.detail.minorityMint;
    body.majorityMint = source.detail.majorityMint;
  }
  const sent = extra?.sent === false || error instanceof CompoundSendError && error.sent === false ? false : extra?.sent;
  if (sent === false) body.sent = false;
  return body;
}
