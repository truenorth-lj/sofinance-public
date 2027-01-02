/** The compound-cleanup routes: prepare, refresh, broadcast and confirm. */
import type { CleanupBatchConfirmation, CleanupBatchPrepared, CleanupBatchPreparedTransaction } from "@/lib/compound-cleanup-batch-types";
import type { CleanupBatchTransaction } from "@/lib/compound-cleanup-batch-attempt";
import type { CompoundReceipt } from "@sofinance/engine/compound-attempt";
import { ApiJsonError, apiJsonStepFromPath, readApiJson } from "@/lib/api/read-api-json";
import { ApiRequestError } from "@/lib/public-error";
import { validConfirmation } from "./cleanup-batch-model";

async function post<T>(url: string, body: unknown, timeoutMs = 15_000): Promise<T> {
  const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    cache: "no-store", signal: AbortSignal.timeout(timeoutMs) });
  const step = apiJsonStepFromPath(url);
  let value: T & { error?: string; sent?: boolean };
  try {
    value = await readApiJson(response, step) as T & { error?: string; sent?: boolean };
  } catch (error) {
    if (error instanceof ApiJsonError) throw new ApiRequestError(error.message, error.sent);
    throw error;
  }
  if (!response.ok) throw new ApiRequestError(value.error || "Cleanup request failed", value.sent === false ? false : undefined);
  return value;
}

type CompoundAccount = CompoundReceipt["compoundAccounts"][number];

export function prepareCleanupBatch(wallet: string, compoundAccounts: CompoundAccount[]): Promise<CleanupBatchPrepared> {
  return post<CleanupBatchPrepared>("/api/compound-cleanup-prepare", { wallet, compoundAccounts }, 120_000);
}

/** Fresh blockhash and permits immediately before the wallet signs. Same transactions, later validity window. */
export function refreshCleanupBatch(wallet: string, prepared: CleanupBatchPrepared): Promise<CleanupBatchPrepared> {
  return post<CleanupBatchPrepared>("/api/compound-cleanup-refresh", {
    wallet, alreadyClosed: prepared.alreadyClosed, transactions: prepared.transactions,
  }, 30_000);
}

/** Sends one signed transaction. The server must answer with the same signature. */
export function broadcastSignedCleanup(wallet: string, item: CleanupBatchPreparedTransaction, signed: { signature: string; signedTransaction: string },
  options: { rebroadcast?: boolean; rebroadcastPermit?: string } = {}) {
  return post<{ signature: string; rebroadcastPermit?: string }>("/api/compound-cleanup-broadcast", { wallet, summary: item.summary,
    permit: item.permit, unsignedTransaction: item.unsignedTransaction, signedTransaction: signed.signedTransaction,
    ...(options.rebroadcast ? { rebroadcast: true } : {}),
    ...(options.rebroadcastPermit ? { rebroadcastPermit: options.rebroadcastPermit } : {}) }, 60_000).then(response => {
    if (response.signature !== signed.signature) throw new Error("Cleanup broadcast signature mismatch; checking original signature");
    return response;
  });
}

/** The confirm route's answer for one sent transaction; throws when it does not match that transaction. */
export async function confirmCleanupTransaction(wallet: string, tx: CleanupBatchTransaction): Promise<CleanupBatchConfirmation> {
  const result = await post<CleanupBatchConfirmation>("/api/compound-cleanup-confirm",
    { wallet, summary: tx.summary, signature: tx.signature });
  if (!validConfirmation(tx, result)) throw new Error("Cleanup verification mismatch");
  return result;
}
