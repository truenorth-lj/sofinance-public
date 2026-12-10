import type { OpenQuote } from "@/lib/dex/client";

/** POST /api/dex/[dex]/quote-open for a serialized open request and its owner; throws the server's error or a status message. */
export async function fetchOpenQuote(descriptorId: string, requestKey: string, owner: string, signal: AbortSignal): Promise<OpenQuote> {
  const response = await fetch(`/api/dex/${encodeURIComponent(descriptorId)}/quote-open`, {
    method: "POST", headers: { "Content-Type": "application/json" }, signal,
    body: JSON.stringify({ request: { ...JSON.parse(requestKey), owner } }),
  });
  const body = await response.json().catch(() => null) as (OpenQuote & { error?: string }) | null;
  if (!response.ok || !body) throw new Error(body?.error || `The quote could not be loaded (server error ${response.status}). Try again in a moment.`);
  return body;
}
