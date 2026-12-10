import { NO_STORE_HEADERS } from "@/lib/http/no-store";
import type { ZodError, ZodType } from "zod";

/** Re-export of the shared no-store header so route handlers share one constant. */
export const NO_STORE = NO_STORE_HEADERS;

/** JSON response with `Cache-Control: no-store`. Extra headers (e.g. Retry-After) are merged in. */
export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return Response.json(body, { status, headers: { ...NO_STORE, ...headers } });
}

/** 400 `{ error: "Invalid JSON" }`: the body could not be parsed as JSON. */
export const invalidJson = (): Response => json({ error: "Invalid JSON" }, 400);

/** 400 `{ error: "Invalid request", issues: [{ path, message }] }`: the body failed its schema. */
export const invalidRequest = (error: ZodError): Response => json({
  error: "Invalid request",
  issues: error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })),
}, 400);

/**
 * Parse the request body as JSON and validate it with `schema`: {@link invalidJson} or {@link invalidRequest} on failure.
 */
export async function readJson<T>(request: Request, schema: ZodType<T>): Promise<T | Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return invalidJson();
  }
  const parsed = schema.safeParse(body);
  return parsed.success ? parsed.data : invalidRequest(parsed.error);
}

/** Run `handler` only when `enabled()` is true; otherwise 404 `{ error: "Not found" }` (no-store). */
export function gated(
  enabled: () => boolean,
  handler: (request: Request) => Response | Promise<Response>,
): (request: Request) => Promise<Response> {
  return async (request) => {
    if (!enabled()) return json({ error: "Not found" }, 404);
    return handler(request);
  };
}
