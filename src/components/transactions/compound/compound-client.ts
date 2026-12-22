import { ApiJsonError, apiJsonStepFromPath, readApiJson } from "@/lib/api/read-api-json";
import { ApiRequestError } from "@/lib/public-error";

/** A failed API call that also keeps the route's machine-readable code (e.g. `rpc_unavailable`). */
class CompoundApiError extends ApiRequestError {
  readonly code?: string;
  readonly status?: number;
  constructor(message: string, sent?: boolean, code?: string, status?: number) {
    super(message, sent);
    if (code) this.code = code;
    if (status !== undefined) this.status = status;
  }
}
/** The route's machine-readable error code, when the failure came from a compound API call. */
export function apiErrorCode(error: unknown) {
  return error instanceof CompoundApiError ? error.code : undefined;
}
export function isRpcUnavailable(error: unknown) {
  return error instanceof CompoundApiError && error.code === "rpc_unavailable";
}

export async function post<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body), cache: "no-store", signal });
  const step = apiJsonStepFromPath(path);
  let value: T & { error?: string; sent?: boolean; code?: string };
  try {
    value = await readApiJson(response, step) as T & { error?: string; sent?: boolean; code?: string };
  } catch (error) {
    if (error instanceof ApiJsonError) {
      throw new CompoundApiError(error.message, error.sent, undefined, error.status);
    }
    throw error;
  }
  if (!response.ok) {
    throw new CompoundApiError(value.error || "Unable to complete on-chain query, please retry later",
      value.sent === false ? false : undefined, typeof value.code === "string" ? value.code : undefined, response.status);
  }
  return value;
}
