import "@/lib/engine-host";
import { PublicKey } from "@solana/web3.js";
import { apiError } from "@/lib/api-response";
import { parseJsonBody } from "@/lib/api/parse-input";
import { solSwapStatusBody } from "@/lib/api/transaction-request-schemas";
import { readSolSwapStepStatus } from "@/lib/dex";

/** Step 1/2 result: what the swap actually delivered (tx meta), never the quote. */
export async function POST(request: Request) {
  try {
    const { wallet, signature, outputMint, lastValidBlockHeight } = await parseJsonBody(request, solSwapStatusBody, "Invalid SOL swap status input");
    const mint = new PublicKey(outputMint).toBase58();
    const result = await readSolSwapStepStatus("raydium-clmm", wallet, signature, mint, lastValidBlockHeight);
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return apiError(error, "SOL swap status check failed");
  }
}
