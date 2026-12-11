import "server-only";
import { VersionedTransaction } from "@solana/web3.js";
import { getSigningSecrets } from "@sofinance/engine/config/server-env";
import { exceedsTxSizeLimit } from "@sofinance/engine/transaction-limits";
import { parseInput } from "@/lib/api/parse-input";
import { permittedTxBody } from "@/lib/api/transaction-request-schemas";
import { verifyTxLandedPermit } from "@/lib/tx-send/permit";

const INVALID = "Invalid transaction input";

/**
 * Shared input check for the pre-wallet guard routes (`/api/tx-simulate`, `/api/tx-expiry`): the exact bytes this app
 * prepared, covered by the prepare-issued check permit (which also signs `lastValidBlockHeight`). Throws on anything else.
 */
export function parsePermittedTx(body: unknown) {
  const { unsignedTransaction, landedPermit, lastValidBlockHeight } = parseInput(permittedTxBody, body, INVALID);
  const bytes = Buffer.from(unsignedTransaction, "base64");
  if (exceedsTxSizeLimit(bytes.length)) throw new Error(INVALID);
  const transaction = VersionedTransaction.deserialize(bytes);
  const wallet = transaction.message.staticAccountKeys[0]?.toBase58();
  if (!wallet || !getSigningSecrets().some(secret => verifyTxLandedPermit(secret, wallet, bytes, lastValidBlockHeight, landedPermit))) {
    throw new Error("This transaction was not prepared by SoFinance");
  }
  return { transaction, wallet, landedPermit, lastValidBlockHeight };
}
