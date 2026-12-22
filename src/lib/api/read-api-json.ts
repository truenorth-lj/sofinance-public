/**
 * Safe browser reader for our JSON API responses. Edge, proxy and gateway failures often return an HTML
 * error page (or an empty body) with a 5xx status. `response.json()` then throws `SyntaxError: Unexpected
 * token '<'`, which the transaction pipeline classifies as `unknown`. This reader never throws that parse
 * error: a non-JSON body becomes {@link ApiJsonError} with the HTTP status and whether retry is safe.
 */

export type ApiJsonStep = "prepare" | "send" | "confirm";

/** Non-JSON (or empty) API body. `status` is the HTTP status so logs can record it instead of a parse failure. */
export class ApiJsonError extends Error {
  readonly status: number;
  readonly step: ApiJsonStep;
  /** Prepare never reached the wallet. Send/confirm leave this unset: submission is unknown. */
  readonly sent?: boolean;
  constructor(status: number, step: ApiJsonStep) {
    super(apiJsonFailureMessage(status, step));
    this.name = "ApiJsonError";
    this.status = status;
    this.step = step;
    if (step === "prepare") this.sent = false;
  }
}

/** User-facing text for a non-JSON API answer. Includes the HTTP status; never the raw body. */
export function apiJsonFailureMessage(status: number, step: ApiJsonStep): string {
  const unavailable = status >= 500 || status === 408 || status === 429
    ? `The service is temporarily unavailable (HTTP ${status}).`
    : `The server returned a response that was not JSON (HTTP ${status}).`;
  if (step === "prepare") return `${unavailable} Nothing was sent, so it is safe to retry.`;
  return `${unavailable} Whether the transaction was submitted is unknown; check before retrying.`;
}

/** Prepare/read vs send vs confirm, from the route path the client posted to. */
export function apiJsonStepFromPath(path: string): ApiJsonStep {
  const lower = path.toLowerCase();
  if (lower.includes("broadcast") || lower.includes("/tx-send")) return "send";
  if (lower.includes("confirm")) return "confirm";
  return "prepare";
}

/**
 * Parse `response` as JSON. Valid JSON (including error bodies) is returned as-is so callers keep their
 * existing `error` / `sent` / `code` handling. A body that is empty or not JSON throws {@link ApiJsonError}.
 */
function statusOf(response: Response): number {
  return typeof response.status === "number" ? response.status : 0;
}

export async function readApiJson(response: Response, step: ApiJsonStep): Promise<unknown> {
  const status = statusOf(response);
  // Real `Response` objects expose `text()`. Some unit-test stubs only implement `json()`.
  if (typeof response.text === "function") {
    const text = await response.text();
    if (!text.trim()) throw new ApiJsonError(status, step);
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new ApiJsonError(status, step);
    }
  }
  try {
    return await response.json();
  } catch (error) {
    if (error instanceof SyntaxError) throw new ApiJsonError(status, step);
    throw error;
  }
}
