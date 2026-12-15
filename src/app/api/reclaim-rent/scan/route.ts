import "@/lib/engine-host";
import { parseWallet } from "@sofinance/engine/api-input";
import { rpcConnection } from "@sofinance/engine/rpc";
import { apiError } from "@/lib/api-response";
import { readCompoundBody } from "@/lib/compound-api";
import { NO_STORE_HEADERS } from "@/lib/http/no-store";
import { reclaimRateLimited } from "@/lib/reclaim-rent/rate-limit";
import { scanReclaimable } from "@/lib/reclaim-rent/scan.server";

export const maxDuration = 60;

/** Read-only: lists the accounts Reclaim rent could close for a wallet. Nothing here signs or sends. */
export async function POST(request: Request) {
  try {
    if (reclaimRateLimited(request, true)) return Response.json({ error: "Too many requests. Try again in a minute." }, { status: 429, headers: NO_STORE_HEADERS });
    const wallet = parseWallet((await readCompoundBody(request)).wallet);
    return Response.json(await scanReclaimable(rpcConnection(), wallet), { headers: NO_STORE_HEADERS });
  } catch (error) { return apiError(error, "Account scan failed"); }
}
