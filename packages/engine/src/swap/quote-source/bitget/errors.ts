export type BitgetQuoteFailure =
  | "not_configured" | "rate_limited" | "timeout" | "aborted" | "http" | "api_error" | "invalid_response" | "network";

export type BitgetQuoteErrorDetail = {
  status?: number;
  errorCode?: number | string;
  /** `local` is our interval gate. `upstream` is Bitget's HTTP 429. */
  limiter?: "local" | "upstream";
};

/** Any reason the Bitget quote is unusable. Selection treats every one of them as "use Jupiter". */
export class BitgetQuoteError extends Error {
  constructor(readonly reason: BitgetQuoteFailure, message: string, readonly detail: BitgetQuoteErrorDetail = {}) {
    super(message);
    this.name = "BitgetQuoteError";
  }
}

/** Log fields that separate our interval gate from Bitget's HTTP 429. Both still use reason `rate_limited`. */
export function bitgetRateLimitFields(error: unknown): { detail?: "local" | "upstream"; httpStatus?: number } {
  if (!(error instanceof BitgetQuoteError) || error.reason !== "rate_limited") return {};
  const detail = error.detail.limiter;
  const httpStatus = error.detail.status;
  return {
    ...(detail ? { detail } : {}),
    ...(typeof httpStatus === "number" ? { httpStatus } : {}),
  };
}

export function bitgetFailureReason(error: unknown): BitgetQuoteFailure {
  return error instanceof BitgetQuoteError ? error.reason : "network";
}
