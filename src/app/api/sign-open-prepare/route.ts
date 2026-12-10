import "@/lib/engine-host";
import { PublicKey } from "@solana/web3.js";
import { getSigningSecrets } from "@sofinance/engine/config/server-env";
import { apiError } from "@/lib/api-response";
import { verifySignToken } from "@/lib/pending-sign-token";
import { prepareOpen, MCP_OPEN_PREPARE } from "@/lib/dex";
import { sendPermitFor } from "@/lib/tx-send/permit";
import { parseJsonBody } from "@/lib/api/parse-input";
import { signOpenPrepareBody } from "@/lib/api/transaction-request-schemas";

/**
 * `/app/sign/<token>` for an MCP open created without `nftMint`: the browser sends
 * the public key of a mint it just generated, and we re-prepare with the token's
 * HMAC-bound inputs (same MCP profile). The mint secret never reaches the server.
 * The MCP profile issues no relay permit, but this page relays through `/api/tx-send` (the mint
 * co-signs after the wallet), so the permit for the re-prepared transaction is added here.
 */
export async function POST(request: Request) {
  try {
    const body = await parseJsonBody(request, signOpenPrepareBody, "Invalid request");
    const nftMint = new PublicKey(body.nftMint).toBase58();
    const [secret, previousSecret] = getSigningSecrets();
    const payload = secret ? await verifySignToken(body.token, secret, previousSecret) : null;
    if (!payload || payload.kind !== "open-position" || !payload.openRequest) {
      return apiError(new Error("Token invalid, expired, or malformed"), "Token invalid, expired, or malformed");
    }
    if (nftMint === payload.wallet) throw new Error("Invalid position NFT mint");
    const { selection, amount, range, floorBps, toleranceBps } = payload.openRequest;
    const prepared = await prepareOpen("raydium-clmm", { wallet: payload.wallet, selection, amount, range, floorBps, toleranceBps, nftMint },
      () => secret, MCP_OPEN_PREPARE);
    const sendPermit = sendPermitFor(payload.wallet, prepared.unsignedTransaction, secret);
    return Response.json({ ...prepared, sendPermit }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return apiError(error, "Open-position preparation failed");
  }
}
