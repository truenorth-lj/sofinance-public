import type { ReclaimItem, ReclaimScan } from "./model";

/** What one prepared transaction is approved to do; the server permit binds it, and the broadcast and confirm routes re-check it. */
export type ReclaimSummary = {
  operation: "reclaim";
  wallet: string;
  items: ReclaimItem[];
  feeLamports: number;
  sizeBytes: number;
  unitsConsumed?: number;
  blockhash: string;
  lastValidBlockHeight: number;
  expiresAt: number;
};

export type ReclaimPreparedTransaction = { summary: ReclaimSummary; permit: string; unsignedTransaction: string };
export type ReclaimPrepared = { wallet: string; gone: string[]; failed: string[]; transactions: ReclaimPreparedTransaction[] };
export type ReclaimConfirmation = { signature: string; status: "pending" | "success" | "failed" | "expired" | "manual-review" };
export type { ReclaimScan };
