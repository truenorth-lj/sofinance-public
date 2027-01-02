import "@/lib/engine-host";
import { VersionedTransaction } from "@solana/web3.js";
import bs58 from "bs58";
import { parseWallet } from "@sofinance/engine/api-input";
import { getSigningSecret, getSigningSecrets } from "@sofinance/engine/config/server-env";
import { rpcConnection } from "@sofinance/engine/rpc";
import { readCompoundBody } from "@/lib/compound-api";
import { parseCleanupBatchSummary, simulateAndVerifyCleanupBatch, validCleanupSignature, verifyCleanupBatchPermit } from "@/lib/compound-cleanup-batch";
import { assertWalletReturnedTransaction } from "@/lib/wallet-returned-guard";
import { exceedsTxSizeLimit } from "@sofinance/engine/transaction-limits";
import { apiError } from "@/lib/api-response";
import { BROADCAST_SEND_OPTIONS } from "@/lib/broadcast-signed-transaction";
import { sendUntilObserved } from "@/lib/send-until-valid";
import { isAlreadyProcessedSendError } from "@/lib/cleanup-rebroadcast";
import { issueCleanupRebroadcastPermit, verifyCleanupRebroadcastPermit } from "@/lib/cleanup-rebroadcast-permit";

export const maxDuration = 120;

async function assertCleanupStillValid(connection: ReturnType<typeof rpcConnection>, lastValidBlockHeight: number) {
  if (await connection.getBlockHeight("confirmed") > lastValidBlockHeight) {
    throw new Error("Cleanup transaction expired before broadcast. Your balance is still in the harvest account. Retry the cleanup.");
  }
}

function recordedRebroadcast(wallet: string, signature: string, lastValidBlockHeight: number, permit: unknown) {
  return getSigningSecrets().some(secret => verifyCleanupRebroadcastPermit(secret, wallet, signature, lastValidBlockHeight, permit));
}

async function signatureAlreadySeen(connection: ReturnType<typeof rpcConnection>, signature: string) {
  try {
    const status = (await connection.getSignatureStatuses([signature], { searchTransactionHistory: true })).value[0];
    return !!status;
  } catch {
    return false;
  }
}

export async function POST(request: Request) {
  let submitted = false;
  try {
    const body = await readCompoundBody(request), wallet = parseWallet(body.wallet);
    if (typeof body.signedTransaction !== "string" || body.signedTransaction.length > 2_500) throw new Error("Invalid signed cleanup transaction");
    const transaction = VersionedTransaction.deserialize(Buffer.from(body.signedTransaction, "base64"));
    const prepared = typeof body.unsignedTransaction === "string"
      ? VersionedTransaction.deserialize(Buffer.from(body.unsignedTransaction, "base64"))
      : transaction;
    if (!validCleanupSignature(transaction, wallet)) throw new Error("Cleanup payer, signature or packet size mismatch");
    if (prepared !== transaction) assertWalletReturnedTransaction(prepared, transaction, wallet);
    const permitInput = { wallet, summary: body.summary,
      message: Buffer.from(prepared.message.serialize()).toString("base64") };
    if (!getSigningSecrets().some(secret => verifyCleanupBatchPermit(secret, permitInput, body.permit))) throw new Error("Cleanup transaction authorization mismatch");
    const summary = await parseCleanupBatchSummary(body.summary, wallet), connection = rpcConnection();
    if (summary.blockhash !== transaction.message.recentBlockhash || exceedsTxSizeLimit(transaction.serialize().length)) {
      throw new Error("Cleanup authorization expired or blockhash mismatch");
    }
    await assertCleanupStillValid(connection, summary.lastValidBlockHeight);
    const expected = bs58.encode(transaction.signatures[0]!);
    // Skip simulation only when this server already recorded that exact signature, or the RPC has already seen it.
    // A client-declared rebroadcast flag is not proof of a prior send.
    const recorded = recordedRebroadcast(wallet, expected, summary.lastValidBlockHeight, body.rebroadcastPermit);
    const seen = !recorded && body.rebroadcast === true ? await signatureAlreadySeen(connection, expected) : false;
    const skipSimulation = recorded || seen;
    if (!skipSimulation) {
      await simulateAndVerifyCleanupBatch({
        connection, transaction, summary, sigVerify: true,
        prepared: prepared !== transaction ? prepared : undefined,
      });
      await assertCleanupStillValid(connection, summary.lastValidBlockHeight);
    }
    const rebroadcastPermit = issueCleanupRebroadcastPermit(getSigningSecret(), wallet, expected, summary.lastValidBlockHeight);
    submitted = true;
    let signature: string;
    if (skipSimulation) {
      try {
        signature = await connection.sendRawTransaction(transaction.serialize(), { skipPreflight: true, preflightCommitment: "confirmed", maxRetries: 3 });
      } catch (error) {
        if (!isAlreadyProcessedSendError(error)) throw error;
        signature = expected;
      }
    } else {
      signature = await sendUntilObserved(connection, transaction.serialize(), summary.lastValidBlockHeight, {
        expectedSignature: expected,
        mismatchMessage: "RPC returned cleanup signature mismatch; verify on-chain status",
        firstSendOptions: BROADCAST_SEND_OPTIONS,
      });
    }
    if (signature !== expected) throw new Error("RPC returned cleanup signature mismatch; verify on-chain status");
    return Response.json({ signature, rebroadcastPermit }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    // Once the RPC send starts, even a rate-limit response can follow an
    // accepted submission or retry. Preserve the signed signature for polling.
    const unsent = !submitted;
    return apiError(error, "Batch cleanup broadcast failed", 400, unsent ? { sent: false } : undefined);
  }
}
