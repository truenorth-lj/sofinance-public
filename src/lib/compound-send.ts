import "@/lib/engine-host";
import "server-only";
import { invalidatePositionHistoryCache } from "./position-history-cache";

import { PublicKey, VersionedTransaction } from "@solana/web3.js";
import bs58 from "bs58";
import { validateSignedCompound } from "@/lib/dex";
import { CompoundSendError } from "./public-error";
import { rpcConnection } from "@sofinance/engine/rpc";
import { broadcastSignedTransaction } from "@/lib/broadcast-signed-transaction";
import type { CompoundSummary } from "@sofinance/engine/compound-types";

export { CompoundSendError };

export async function reverifySignedCompound(
  wallet: string, transaction: VersionedTransaction, summary: CompoundSummary,
  prepared?: VersionedTransaction,
) {
  const connection = rpcConnection();
  // The compound submit contract (MCP) is Raydium's; the position checks and simulation are its registry binding.
  await validateSignedCompound("raydium-clmm", { transaction, wallet, summary, prepared }, connection);
  if (Date.now() >= summary.expiresAt || await connection.getBlockHeight("confirmed") > summary.lastValidBlockHeight) {
    throw new Error("Compound transaction expired before broadcast");
  }
  if (!transaction.message.staticAccountKeys[0]?.equals(new PublicKey(wallet))) throw new Error("Compound payer mismatch");
  return connection;
}

export async function sendSignedCompoundTransaction(
  wallet: string, transaction: VersionedTransaction, summary: CompoundSummary,
  prepared?: VersionedTransaction,
) {
  let connection;
  try {
    connection = await reverifySignedCompound(wallet, transaction, summary, prepared);
  } catch (error) {
    throw new CompoundSendError(error, false);
  }
  try {
    const expected = bs58.encode(transaction.signatures[0]!);
    const signature = await broadcastSignedTransaction({
      connection, transaction, expectedSignature: expected,
      mismatchMessage: "RPC returned compound signature mismatch, please verify on-chain status",
    });
    invalidatePositionHistoryCache(summary.positionMint);
    return { signature };
  } catch (error) {
    // The retrying RPC exposes only its last error. Even a preflight rejection
    // may follow an accepted send whose response was lost; keep the original
    // signature pending until reconciliation establishes its outcome.
    throw new CompoundSendError(error);
  }
}
