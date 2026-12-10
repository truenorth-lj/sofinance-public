import "@/lib/engine-host";
import { VersionedTransaction } from "@solana/web3.js";
import nacl from "tweetnacl";
import { apiError } from "@/lib/api-response";
import { parseInput, parseJsonBody } from "@/lib/api/parse-input";
import { base64Tx, txSendBody } from "@/lib/api/transaction-request-schemas";
import { getSigningSecrets } from "@sofinance/engine/config/server-env";
import { rpcConnection } from "@sofinance/engine/rpc";
import { exceedsTxSizeLimit, isZeroSignature } from "@sofinance/engine/transaction-limits";
import { assertWalletReturnedTransaction } from "@sofinance/engine/wallet-returned-tx";
import { verifyTxSendPermit } from "@/lib/tx-send/permit";
import { clientIp } from "@/lib/request-origin/client-ip";
import { txSendRateLimited } from "@/lib/tx-send/rate-limit";
import { assertStrictRelayMatch, rpcLookupResolver } from "@/lib/tx-send/strict-match";
import { broadcastSignedTransaction } from "@/lib/broadcast-signed-transaction";

const NO_STORE = { "Cache-Control": "no-store" } as const;

/** One base64 transaction field: refused with "Invalid <label>" when missing, too long or over the size limit. */
function decode(value: unknown, label: string) {
  const bytes = Buffer.from(parseInput(base64Tx, value, `Invalid ${label}`), "base64");
  if (exceedsTxSizeLimit(bytes.length)) throw new Error(`Invalid ${label}`);
  return { transaction: VersionedTransaction.deserialize(bytes), bytes };
}

/**
 * Fallback send for the shared transaction pipeline, used only when the wallet cannot
 * broadcast itself (no signAndSendTransaction) or a co-signer must sign after the wallet.
 *
 * Checked at send, in order (each refusal is a plain 4xx with `sent: false`, never reported to Sentry):
 * 1. Per-IP rate limit (20 requests / minute / instance) → 429.
 * 2. Send permit: HMAC that prepare issued over the prepared transaction bytes + fee payer; the relay
 *    only forwards transactions this app built (not an open relay).
 * 3. Wallet-returned guard: the signed message keeps the prepared fee payer, blockhash and required
 *    signers, then the strict comparison (`assertStrictRelayMatch`): every prepared instruction
 *    unchanged and in order, and any added instruction only from ComputeBudget, Lighthouse or Memo
 *    (static program key). Lookup-table accounts are compared slot-for-slot when the table lookups
 *    are unchanged, otherwise resolved over RPC; an unresolvable table is refused, never skipped.
 * 4. Every required signature is present and verifies.
 * Then one sendRawTransaction with preflight and `maxRetries: 3`, so the RPC node rebroadcasts
 * for us; there is no resend loop and no expiry gate (Solana rejects an expired blockhash itself).
 * There is no send-time re-simulation of our own beyond RPC preflight, no liquidity-floor check:
 * those ran at prepare time and the on-chain instruction limits (slippage minimums) still apply.
 */
export async function POST(request: Request) {
  if (txSendRateLimited(clientIp(request))) {
    return Response.json({ error: "Too many transaction submissions. Wait a minute and try again.", sent: false },
      { status: 429, headers: { ...NO_STORE, "Retry-After": "60" } });
  }
  let transaction: VersionedTransaction;
  try {
    const body = await parseJsonBody(request, txSendBody, "Invalid signed transaction");
    transaction = decode(body.signedTransaction, "signed transaction").transaction;
    const { transaction: prepared, bytes: preparedBytes } = decode(body.unsignedTransaction, "prepared transaction");
    const payer = prepared.message.staticAccountKeys[0]?.toBase58();
    if (!payer || !getSigningSecrets().some(secret => verifyTxSendPermit(secret, payer, preparedBytes, body.sendPermit))) {
      throw new Error("This transaction was not prepared by SoFinance, so it was not sent");
    }
    assertWalletReturnedTransaction(prepared, transaction, payer);
    await assertStrictRelayMatch(prepared, transaction, rpcLookupResolver(rpcConnection()));
    const message = transaction.message.serialize();
    const required = transaction.message.header.numRequiredSignatures;
    if (required < 1 || transaction.signatures.length !== required) throw new Error("Invalid signed transaction");
    for (let index = 0; index < required; index++) {
      const signature = transaction.signatures[index];
      const signer = transaction.message.staticAccountKeys[index];
      if (!signer || isZeroSignature(signature) || !nacl.sign.detached.verify(message, signature!, signer.toBytes())) {
        throw new Error("A required signature is missing or invalid");
      }
    }
  } catch (error) {
    return apiError(error, "Transaction submission failed", 400, { sent: false });
  }
  try {
    const signature = await broadcastSignedTransaction({
      connection: rpcConnection(), transaction,
      mismatchMessage: "RPC returned a different signature",
    });
    return Response.json({ signature }, { headers: NO_STORE });
  } catch (error) {
    // This RPC attempt's preflight does not prove the signed bytes never landed: a wallet may already have sent
    // them, or our RPC pool may have accepted them before a timeout/retry/failover. Leave sent undecided so the
    // client tracks the signed transaction's exact signature instead of offering a new transaction immediately.
    const preflight = /simulation failed|preflight|blockhash not found|insufficient funds|custom program error/i.test(String((error as Error)?.message ?? ""));
    if (preflight) return apiError(error, "Transaction submission failed", 400);
    // Unknown outcome (network / RPC fault): the bytes may have reached the network. 5xx, reported once.
    return apiError(error, "Transaction submission failed", 502, { transaction: true });
  }
}
