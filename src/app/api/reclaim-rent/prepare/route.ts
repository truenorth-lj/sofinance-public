import "@/lib/engine-host";
import { parseWallet } from "@sofinance/engine/api-input";
import { getSigningSecret } from "@sofinance/engine/config/server-env";
import { rpcConnection } from "@sofinance/engine/rpc";
import { apiError } from "@/lib/api-response";
import { readCompoundBody } from "@/lib/compound-api";
import { NO_STORE_HEADERS } from "@/lib/http/no-store";
import { buildReclaimBatch, issueReclaimPermit, MAX_RECLAIM_ITEMS } from "@/lib/reclaim-rent/build.server";
import { reclaimRateLimited } from "@/lib/reclaim-rent/rate-limit";
import type { ReclaimPrepared } from "@/lib/reclaim-rent/types";

export const maxDuration = 120;

/** Builds and simulates the selected accounts' transactions from a fresh scan; the browser sends only account ids. */
export async function POST(request: Request) {
  try {
    if (reclaimRateLimited(request, true)) return Response.json({ error: "Too many requests. Try again in a minute." }, { status: 429, headers: NO_STORE_HEADERS });
    const body = await readCompoundBody(request), wallet = parseWallet(body.wallet);
    const ids = body.ids;
    if (!Array.isArray(ids) || !ids.length || ids.length > MAX_RECLAIM_ITEMS || ids.some((id) => typeof id !== "string" || id.length > 44)) throw new Error("Invalid account selection");
    const prepared = await buildReclaimBatch(rpcConnection(), wallet, ids as string[]);
    const response: ReclaimPrepared = { wallet, gone: prepared.gone, failed: prepared.failed, transactions: prepared.transactions.map(({ summary, transaction }) => ({ summary,
      permit: issueReclaimPermit(getSigningSecret(), { wallet, summary, message: Buffer.from(transaction.message.serialize()).toString("base64") }),
      unsignedTransaction: Buffer.from(transaction.serialize()).toString("base64") })) };
    return Response.json(response, { headers: NO_STORE_HEADERS });
  } catch (error) { return apiError(error, "Reclaim preparation failed"); }
}
