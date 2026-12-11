import * as z from "zod/mini";
import { lenient, readJsonResponse } from "@/lib/api/read-json-response";
import type { PendingSignPayload } from "@/lib/pending-sign-token";
import { notSentRetryMessage } from "@/lib/public-error";

/** Browser data layer of the agent sign page: the two routes it calls before the wallet signs. */

/** `/api/sign-open-prepare` answer: the re-prepared open with the browser-created mint, or its error. */
const SignOpenPrepareResponse = z.object({
  unsignedTransaction: lenient(z.string()), permit: lenient(z.string()), sendPermit: lenient(z.string()), error: lenient(z.string()),
  summary: lenient(z.looseObject({ wallet: z.string(), nftMint: z.string() })),
});
type SignOpenPrepared = z.infer<typeof SignOpenPrepareResponse>;

type SignTokenVerification = { ok: true; payload: PendingSignPayload } | { ok: false; error: string };

/** Verifies a sign token. A rejected token is `ok: false`; a network or JSON failure throws. */
export async function verifySignToken(token: string): Promise<SignTokenVerification> {
  const response = await fetch("/api/verify-sign-token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token }),
    cache: "no-store",
  });

  const data = await response.json();

  if (!response.ok) return { ok: false, error: data.error || "Sign token invalid, expired, or malformed" };
  return { ok: true, payload: data as PendingSignPayload };
}

/**
 * Re-prepares an MCP open created without `nftMint` with the browser-created mint's public key.
 * A rejected request throws with the not-sent retry hint; the caller still checks the answer is complete.
 */
export async function prepareSignOpen(token: string, nftMint: string): Promise<SignOpenPrepared> {
  const response = await fetch("/api/sign-open-prepare", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token, nftMint }),
    cache: "no-store",
  });
  const data = await readJsonResponse(response, SignOpenPrepareResponse);
  if (!response.ok) throw new Error(notSentRetryMessage(data.error || "Open-position preparation failed"));
  return data;
}
