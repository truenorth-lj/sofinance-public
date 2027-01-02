import "@/lib/engine-host";
import { parseWallet } from "@sofinance/engine/api-input";
import { rpcConnection } from "@sofinance/engine/rpc";
import { refreshCleanupBatchBlockhash } from "@/lib/cleanup-fresh-blockhash";
import type { CleanupBatchPrepared, CleanupBatchPreparedTransaction } from "@/lib/compound-cleanup-batch-types";
import { apiError } from "@/lib/api-response";

export const maxDuration = 30;

async function readRefreshBody(request: Request) {
  const text = await request.text();
  if (text.length > 200_000) throw new Error("Compound request too large");
  const parsed: unknown = JSON.parse(text);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Invalid compound input");
  return parsed as Record<string, unknown>;
}

/** Fresh blockhash and permits for an already simulated cleanup batch, taken immediately before signing. */
export async function POST(request: Request) {
  try {
    const body = await readRefreshBody(request), wallet = parseWallet(body.wallet);
    if (!Array.isArray(body.transactions) || body.transactions.length > 32) throw new Error("Invalid cleanup refresh");
    const alreadyClosed = Array.isArray(body.alreadyClosed) ? body.alreadyClosed.filter((item): item is string => typeof item === "string") : [];
    const transactions = body.transactions as CleanupBatchPreparedTransaction[];
    if (transactions.some((item) => !item || typeof item.permit !== "string" || typeof item.unsignedTransaction !== "string" || !item.summary)) {
      throw new Error("Invalid cleanup refresh");
    }
    const response: CleanupBatchPrepared = await refreshCleanupBatchBlockhash(rpcConnection(), wallet, transactions, alreadyClosed);
    return Response.json(response, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return apiError(error, "Batch cleanup blockhash refresh failed"); }
}
