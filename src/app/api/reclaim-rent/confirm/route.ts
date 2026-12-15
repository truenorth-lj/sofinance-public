import "@/lib/engine-host";
import { PublicKey } from "@solana/web3.js";
import { parseWallet } from "@sofinance/engine/api-input";
import { rpcConnection } from "@sofinance/engine/rpc";
import { resetRpcCache } from "@sofinance/engine/rpc/cache";
import { apiError } from "@/lib/api-response";
import { readCompoundBody } from "@/lib/compound-api";
import { NO_STORE_HEADERS } from "@/lib/http/no-store";
import { reclaimRateLimited } from "@/lib/reclaim-rent/rate-limit";
import type { ReclaimConfirmation, ReclaimSummary } from "@/lib/reclaim-rent/types";

/** Whether a sent reclaim transaction finalized, failed or expired. Success needs the finalized receipt and every required account gone. */
export async function POST(request: Request) {
  try {
    if (reclaimRateLimited(request, false)) return Response.json({ error: "Too many requests. Try again in a minute." }, { status: 429, headers: NO_STORE_HEADERS });
    const body = await readCompoundBody(request), wallet = parseWallet(body.wallet);
    if (typeof body.signature !== "string" || !/^[1-9A-HJ-NP-Za-km-z]{80,90}$/.test(body.signature)) throw new Error("Invalid reclaim signature");
    const summary = body.summary as ReclaimSummary, signature = body.signature, connection = rpcConnection();
    if (summary?.operation !== "reclaim" || summary.wallet !== wallet || !Array.isArray(summary.items)) throw new Error("Invalid reclaim summary");
    const respond = (status: ReclaimConfirmation["status"]) => {
      if (status === "success") resetRpcCache();
      return Response.json({ signature, status } satisfies ReclaimConfirmation, { headers: NO_STORE_HEADERS });
    };
    let observed;
    try { observed = (await connection.getSignatureStatuses([signature], { searchTransactionHistory: true })).value[0]; }
    catch { return respond("pending"); }
    if (observed?.err) return respond("failed");
    if (observed && observed.confirmationStatus !== "finalized") return respond("pending");
    const required = summary.items.flatMap((item) => item.closes.filter((close) => close.required).map((close) => new PublicKey(close.address)));
    try {
      const accounts = await connection.getMultipleAccountsInfo(required, "finalized");
      if (observed) return respond(accounts.every((info) => info === null) ? "success" : "manual-review");
      // Not on-chain: only a blockhash beyond its validity window with every account still open means it never landed.
      if (await connection.getBlockHeight("finalized") <= summary.lastValidBlockHeight) return respond("pending");
      return respond(accounts.every((info) => info !== null) ? "expired" : "manual-review");
    } catch { return respond("pending"); }
  } catch (error) { return apiError(error, "Reclaim verification failed"); }
}
