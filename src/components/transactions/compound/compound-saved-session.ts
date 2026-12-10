/**
 * Reads and writes of the compound records a wallet keeps in this browser: its attempts, its harvest-account receipts and
 * the cleanup batch. Synchronous storage only, no React; the controller decides when to read and what to dispatch.
 */
import { safeLocalStorage } from "@/lib/safe-storage";
import { loadCleanupBatch } from "@/lib/compound-cleanup-batch-attempt";
import { compoundReceiptsKey, listCompoundAttempts, loadCompoundAttempt, loadCompoundReceipts, loadPrimaryWalletCompoundAttempt,
  type CompoundAttempt, type CompoundReceipt } from "@sofinance/engine/compound-attempt";

/** A wallet's saved attempt and receipts, as the controller loads them. */
type SavedCompoundSession = { attempt: CompoundAttempt | null; receipts: CompoundReceipt[]; invalid: boolean };

/**
 * The session shown when a wallet loads. Wallet-level: prefer this mint's attempt, else keep the newest other attempt as
 * history (Phase A behavior), so changing the selected NFT never resets confirmation of an attempt in flight.
 * Throws when storage cannot be read.
 */
export function loadWalletCompoundSession(wallet: string, positionMint: string | undefined): SavedCompoundSession {
  const savedReceipts = loadCompoundReceipts(safeLocalStorage(), wallet);
  const listed = listCompoundAttempts(safeLocalStorage(), wallet);
  const own = positionMint ? listed.attempts.find((item) => item.positionMint === positionMint) : undefined;
  const saved = listed.invalid
    ? { attempt: null, invalid: true as const }
    : { attempt: own ?? listed.attempts.slice().sort((a, b) => b.createdAt - a.createdAt)[0] ?? null,
        invalid: false as const };
  return { attempt: saved.attempt, receipts: savedReceipts.receipts, invalid: saved.invalid || savedReceipts.invalid };
}

/**
 * The session another flow (Compound all) may have written: this mint's attempt, or the wallet's primary one without a mint.
 * `sameAttempt` is true when both records verify and the attempt is the one already shown, so only receipts changed.
 * Throws when storage cannot be read.
 */
export function reloadCompoundSession(wallet: string, positionMint: string | undefined, shownSignature: string | null): SavedCompoundSession & { sameAttempt: boolean } {
  const savedReceipts = loadCompoundReceipts(safeLocalStorage(), wallet);
  const saved = positionMint
    ? loadCompoundAttempt(safeLocalStorage(), wallet, positionMint)
    : loadPrimaryWalletCompoundAttempt(safeLocalStorage(), wallet);
  return { attempt: saved.attempt, receipts: savedReceipts.receipts, invalid: saved.invalid || savedReceipts.invalid,
    sameAttempt: !saved.invalid && !savedReceipts.invalid && (saved.attempt?.signature || null) === shownSignature };
}

/** The wallet's saved receipts, as stored now. */
export function savedCompoundReceipts(wallet: string): CompoundReceipt[] {
  return loadCompoundReceipts(safeLocalStorage(), wallet).receipts;
}

/** A saved cleanup batch is unreadable or still has a sent transaction that has not settled: no compound may start. */
export function cleanupBatchUnsettled(wallet: string): boolean {
  const savedBatch = loadCleanupBatch(safeLocalStorage(), wallet);
  return savedBatch.invalid || !!savedBatch.attempt?.transactions.some(tx => !tx.unsent && !["success", "failed", "expired"].includes(tx.status));
}

const sortedJoin = (addresses: readonly string[]) => [...addresses].sort().join(":");

/** The server's "already closed" answer names exactly this receipt's harvest accounts. */
export function closedAccountsMatch(accounts: unknown, receipt: CompoundReceipt): accounts is string[] {
  return Array.isArray(accounts) && accounts.length === receipt.compoundAccounts.length &&
    sortedJoin(accounts) === sortedJoin(receipt.compoundAccounts.map(account => account.address));
}

/** Drops the receipt whose harvest accounts the chain already closed, verifies the write, and returns the receipts now saved. */
export function forgetClosedHarvestAccounts(wallet: string, receipt: CompoundReceipt, accounts: readonly string[]): CompoundReceipt[] {
  const saved = loadCompoundReceipts(safeLocalStorage(), wallet);
  if (saved.invalid) throw new Error("Local harvest account records need verification before cleanup can continue");
  const key = compoundReceiptsKey(wallet);
  const serialized = JSON.stringify(saved.receipts.filter(item => item.sourceSignature !== receipt.sourceSignature ||
    sortedJoin(item.compoundAccounts.map(account => account.address)) !== sortedJoin(accounts)));
  safeLocalStorage().setItem(key, serialized);
  if (safeLocalStorage().getItem(key) !== serialized) throw new Error("Unable to save the cleaned account record");
  return savedCompoundReceipts(wallet);
}
