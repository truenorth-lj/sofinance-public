import type { ReclaimConfirmation, ReclaimPrepared, ReclaimScan, ReclaimSummary } from "./types";

/** The browser's side of the four Reclaim rent routes. Only account ids go up; every transaction is built and simulated on the server. */
async function post<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`/api/reclaim-rent/${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), cache: "no-store", signal });
  const payload = await response.json().catch(() => null) as (T & { error?: string }) | null;
  if (!response.ok || !payload) throw new Error(payload?.error ?? `Request failed (${response.status})`);
  return payload;
}

export const scanReclaim = (wallet: string, signal?: AbortSignal) => post<ReclaimScan>("scan", { wallet }, signal);
export const prepareReclaim = (wallet: string, ids: string[]) => post<ReclaimPrepared>("prepare", { wallet, ids });
export const broadcastReclaim = async (input: { wallet: string; summary: ReclaimSummary; permit: string; unsignedTransaction: string; signedTransaction: string }) =>
  (await post<{ signature: string }>("broadcast", input)).signature;
export const confirmReclaim = (wallet: string, summary: ReclaimSummary, signature: string) => post<ReclaimConfirmation>("confirm", { wallet, summary, signature });
