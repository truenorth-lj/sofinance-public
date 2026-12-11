/** Internal signed-open validation, after the transport's permit and signature checks. */
import type { Connection, VersionedTransaction } from "@solana/web3.js";
import type { OpenPositionSummary } from "@sofinance/engine/open-types";

export type OpenValidationCommand = {
  transaction: VersionedTransaction;
  /** The paying wallet, already checked against the summary and the transaction's fee payer. */
  wallet: string;
  summary: OpenPositionSummary;
  prepared?: VersionedTransaction;
};
/** Pool admission and simulation of a signed open. Preserves transaction and Connection identities; does not authorize or broadcast. */
export type ValidateSignedOpen = (command: OpenValidationCommand, connection: Connection) => Promise<void>;
