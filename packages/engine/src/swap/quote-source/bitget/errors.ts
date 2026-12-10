export type BitgetQuoteFailure =
  | "not_configured" | "rate_limited" | "timeout" | "aborted" | "http" | "api_error" | "invalid_response" | "network";

/** Any reason the Bitget quote is unusable. Selection treats every one of them as "use Jupiter". */
export class BitgetQuoteError extends Error {
  constructor(readonly reason: BitgetQuoteFailure, message: string, readonly detail: { status?: number; errorCode?: number | string } = {}) {
    super(message);
    this.name = "BitgetQuoteError";
  }
}

export function bitgetFailureReason(error: unknown): BitgetQuoteFailure {
  return error instanceof BitgetQuoteError ? error.reason : "network";
}
