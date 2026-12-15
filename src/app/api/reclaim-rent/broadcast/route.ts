import "@/lib/engine-host";
import { VersionedTransaction } from "@solana/web3.js";
import { parseWallet } from "@sofinance/engine/api-input";
import { getSigningSecrets } from "@sofinance/engine/config/server-env";
import { rpcConnection } from "@sofinance/engine/rpc";
import { exceedsTxSizeLimit } from "@sofinance/engine/transaction-limits";
import { apiError } from "@/lib/api-response";
import { broadcastSignedTransaction } from "@/lib/broadcast-signed-transaction";
import { readCompoundBody } from "@/lib/compound-api";
import { NO_STORE_HEADERS } from "@/lib/http/no-store";
import { simulateAndVerifyReclaim, validReclaimSignature, verifyReclaimPermit } from "@/lib/reclaim-rent/build.server";
import { reclaimRateLimited } from "@/lib/reclaim-rent/rate-limit";
import type { ReclaimSummary } from "@/lib/reclaim-rent/types";
import { assertWalletReturnedTransaction } from "@/lib/wallet-returned-guard";

export const maxDuration = 120;

/** Sends one signed reclaim transaction after checking the permit, the wallet's signature and a fresh simulation. */
export async function POST(request: Request) {
  let submitted = false;
  try {
    if (reclaimRateLimited(request, false)) return Response.json({ error: "Too many requests. Try again in a minute." }, { status: 429, headers: NO_STORE_HEADERS });
    const body = await readCompoundBody(request), wallet = parseWallet(body.wallet);
    if (typeof body.signedTransaction !== "string" || body.signedTransaction.length > 2_500) throw new Error("Invalid signed reclaim transaction");
    const transaction = VersionedTransaction.deserialize(Buffer.from(body.signedTransaction, "base64"));
    const prepared = typeof body.unsignedTransaction === "string" ? VersionedTransaction.deserialize(Buffer.from(body.unsignedTransaction, "base64")) : transaction;
    if (!validReclaimSignature(transaction, wallet)) throw new Error("Reclaim payer, signature or packet size mismatch");
    if (prepared !== transaction) assertWalletReturnedTransaction(prepared, transaction, wallet);
    const summary = body.summary as ReclaimSummary;
    const permitInput = { wallet, summary, message: Buffer.from(prepared.message.serialize()).toString("base64") };
    if (!getSigningSecrets().some((secret) => verifyReclaimPermit(secret, permitInput, body.permit))) throw new Error("Reclaim authorization mismatch");
    const connection = rpcConnection();
    if (summary.operation !== "reclaim" || summary.wallet !== wallet || summary.blockhash !== transaction.message.recentBlockhash || exceedsTxSizeLimit(transaction.serialize().length) ||
      Date.now() >= summary.expiresAt || await connection.getBlockHeight("confirmed") > summary.lastValidBlockHeight) throw new Error("Reclaim authorization expired or blockhash mismatch");
    await simulateAndVerifyReclaim({ connection, transaction, summary, sigVerify: true, prepared: prepared !== transaction ? prepared : undefined });
    const signature = await broadcastSignedTransaction({ connection, transaction, expiry: { lastValidBlockHeight: summary.lastValidBlockHeight, expiresAt: summary.expiresAt },
      expiredMessage: "Reclaim transaction expired before broadcast", mismatchMessage: "RPC returned a different signature; check the transaction on-chain",
      onBeforeSend: () => { submitted = true; } });
    return Response.json({ signature }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    // Once the send began the signature may already be accepted: keep it for confirmation instead of reporting "not sent".
    return apiError(error, "Reclaim broadcast failed", 400, submitted ? undefined : { sent: false });
  }
}
