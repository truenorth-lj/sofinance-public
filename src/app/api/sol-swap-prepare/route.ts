import "@/lib/engine-host";
import { PublicKey } from "@solana/web3.js";
import { withJupiterRelay } from "@/lib/jupiter-relay-route";
import { apiError } from "@/lib/api-response";
import { parseJsonBody } from "@/lib/api/parse-input";
import { solSwapPrepareBody } from "@/lib/api/transaction-request-schemas";
import { prepareSolSwapStep } from "@/lib/dex";

/** Step 1/2 of a SOL deposit: SOL -> pool token swap (fee inside the swap). */
export async function POST(request: Request) {
  return withJupiterRelay(request, async () => {
    try {
      const body = await parseJsonBody(request, solSwapPrepareBody, "Invalid pool or input amount");
      let poolId: string;
      try { poolId = new PublicKey(body.poolId).toBase58(); } catch { throw new Error("Invalid pool or input amount"); }
      const prepared = await prepareSolSwapStep("raydium-clmm", body.wallet, poolId, body.amount);
      return Response.json(prepared, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      return apiError(error, "SOL swap preparation failed");
    }
  });
}
