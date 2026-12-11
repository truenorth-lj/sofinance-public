/** Compatibility DTOs for native yield reads; no generic trading capability is implied. */
import type { Connection, ParsedTransactionWithMeta } from "@solana/web3.js";
import type { CompoundAttempt, CompoundReceipt } from "@sofinance/engine/compound-attempt";
import type { CompoundChainStatus, CompoundPositionState } from "@sofinance/engine/compound-types";
import type { CompoundRecoveryAccount } from "@sofinance/engine/compound-recovery-types";
import type { CompoundRecoveryCommand } from "./compound-prepare";
import type { confirmedCompoundReceipt } from "@/lib/compound-receipt";
export type CompoundReadCommand = { wallet: string; positionMint: string };
export type CompoundConfirmCommand = { wallet: string; attempt: CompoundAttempt };
export type CompoundImportCommand = { wallet: string; signature: string };
/** An import whose finalized transaction the caller already read and matched to `signature`. */
export type CompoundReceiptProofCommand = CompoundImportCommand & { transaction: ParsedTransactionWithMeta };
export type CompoundConfirmationResult = {
  signature: string; state: CompoundPositionState | null;
  status: "pending" | "success" | "failed" | "expired" | "manual-review";
  chainStatus: CompoundChainStatus;
  /**
   * Whether the confirming RPC has seen the signature. `false` means it is not on Solana (yet), so a sign-only
   * recovery relay may send the same signed bytes again. Omitted when the RPC could not answer.
   */
  onChain?: boolean;
  receipt?: ReturnType<typeof confirmedCompoundReceipt>;
  transactionError?: unknown;
};
export type ReadCompoundState = (command: CompoundReadCommand, connection: Connection) => Promise<CompoundPositionState>;
export type ConfirmCompound = (command: CompoundConfirmCommand, connection: Connection) => Promise<CompoundConfirmationResult>;
export type ImportCompoundReceipt = (command: CompoundImportCommand, connection: Connection) => Promise<CompoundReceipt>;
export type VerifyCompoundReceipt = (command: CompoundReceiptProofCommand, connection: Connection) => Promise<CompoundReceipt>;
/** Reads compound source (harvest) accounts for cleanup; at most two per call. */
export type ReadCompoundRecoveryAccounts = (command: CompoundRecoveryCommand, connection: Connection) => Promise<CompoundRecoveryAccount[]>;
