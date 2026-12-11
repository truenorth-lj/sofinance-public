import type { RhcOpenResponse, RhcPrepareRequest, RhcSigned } from "./rhc-open-model";

/** `/api/rhc-univ4-open`: `prepare` quotes and simulates; `finalize` re-quotes with the Permit2 signature. Never signs or sends. */
async function postRhcOpen(body: Record<string, unknown>): Promise<RhcOpenResponse> {
  const response = await fetch("/api/rhc-univ4-open", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body), signal: AbortSignal.timeout(30_000) });
  return await response.json().catch(() => null) as RhcOpenResponse;
}

export const prepareRhcOpen = (request: RhcPrepareRequest) => postRhcOpen({ action: "prepare", ...request });

export const finalizeRhcOpen = (request: RhcPrepareRequest, attempt: number, signed: RhcSigned) =>
  postRhcOpen({ action: "finalize", ...request, attempt, signature: signed.signature, permit: signed.permit });
