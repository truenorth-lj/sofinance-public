/**
 * Next.js aborts `request.signal` with a `ResponseAborted` error when the browser closes the connection (tab closed,
 * navigation, mobile app switched). Anything downstream (fetch, web3.js RPC calls) then fails with that error, or
 * with a message that ends in "ResponseAborted". The reader is gone, so nothing needs to be answered or reported.
 *
 * Only this exact name counts. A plain `AbortError` or `TimeoutError` can come from our own deadlines, which are
 * real failures and stay reported.
 */
const CLIENT_ABORT = /\bResponseAborted\b/;
const MAX_CAUSE_DEPTH = 5;

export function isClientAbortError(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < MAX_CAUSE_DEPTH && current !== null && current !== undefined; depth++) {
    if (typeof current === "string") return CLIENT_ABORT.test(current);
    if (typeof current !== "object") return false;
    const { name, message, cause } = current as { name?: unknown; message?: unknown; cause?: unknown };
    if (typeof name === "string" && CLIENT_ABORT.test(name)) return true;
    if (typeof message === "string" && CLIENT_ABORT.test(message)) return true;
    current = cause;
  }
  return false;
}

/** HTTP status nginx and others log for "client closed the request"; nobody reads it. */
export const CLIENT_CLOSED_REQUEST_STATUS = 499;
