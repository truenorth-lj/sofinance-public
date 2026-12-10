import { describe, expect, it } from "vitest";
import type { CleanupBatchAttempt, CleanupBatchTransaction } from "@/lib/compound-cleanup-batch-attempt";
import type { CleanupBatchConfirmation } from "@/lib/compound-cleanup-batch-types";
import {
  cleanupBatchView, confirmableTransactions, newlySucceeded, pendingPollKey, validConfirmation, withConfirmations,
} from "./cleanup-batch-model";

/** One source account per transaction, named after its signature, and one receipt per source. */
const tx = (signature: string, status: CleanupBatchTransaction["status"], extra: Partial<CleanupBatchTransaction> = {}) =>
  ({ signature, status, summary: { compoundAccounts: [{ address: `${signature}-source` }] }, ...extra }) as unknown as CleanupBatchTransaction;
const batch = (...transactions: CleanupBatchTransaction[]): CleanupBatchAttempt => ({ version: 1, wallet: "w", createdAt: 1, alreadyClosed: [], transactions,
  receipts: transactions.map(item => ({ compoundAccounts: item.summary.compoundAccounts })) as unknown as CleanupBatchAttempt["receipts"] });

describe("cleanup batch model", () => {
  it("confirms sent pending transactions, and manual-review ones only on request", () => {
    const attempt = batch(tx("a", "pending"), tx("b", "manual-review"), tx("c", "pending", { unsent: true }), tx("d", "success"));
    expect(confirmableTransactions(attempt, false).map(item => item.signature)).toEqual(["a"]);
    expect(confirmableTransactions(attempt, true).map(item => item.signature)).toEqual(["a", "b"]);
    expect(pendingPollKey(attempt)).toBe("a");
    expect(pendingPollKey(batch(tx("a", "pending"), tx("e", "pending")))).toBe("a:e");
    expect(pendingPollKey(null)).toBe("");
  });

  it("accepts only a confirmation for the same signature with known statuses, and success only on chain success", () => {
    const sent = tx("a", "pending");
    const answer = (value: Partial<CleanupBatchConfirmation>) => ({ signature: "a", status: "pending", chainStatus: "pending", ...value }) as CleanupBatchConfirmation;
    expect(validConfirmation(sent, answer({}))).toBe(true);
    expect(validConfirmation(sent, answer({ status: "success", chainStatus: "success" }))).toBe(true);
    expect(validConfirmation(sent, answer({ signature: "b" }))).toBe(false);
    expect(validConfirmation(sent, answer({ status: "bogus" as CleanupBatchConfirmation["status"] }))).toBe(false);
    expect(validConfirmation(sent, answer({ chainStatus: "bogus" as CleanupBatchConfirmation["chainStatus"] }))).toBe(false);
    expect(validConfirmation(sent, answer({ status: "success", chainStatus: "pending" }))).toBe(false);
  });

  it("merges results by signature and spots a new success", () => {
    const before = batch(tx("a", "pending"), tx("b", "success"));
    const after = withConfirmations(before, [tx("a", "success")]);
    expect(after.transactions.map(item => item.status)).toEqual(["success", "success"]);
    expect(newlySucceeded(before, after)).toBe(true);
    expect(newlySucceeded(after, after)).toBe(false);
  });

  it("shows the stage message first, then review, unresolved, done or partial", () => {
    expect(cleanupBatchView(null, null)).toEqual({ unresolved: false, progress: null });
    const pending = batch(tx("a", "pending"));
    expect(cleanupBatchView(pending, "wallet").progress?.message).toBe("Approve the cleanup batch once in your wallet.");
    expect(cleanupBatchView(pending, null)).toMatchObject({ unresolved: true, progress: { running: true,
      message: "Checking signed cleanup transactions. Temporary connection errors retry automatically; no further signature is needed." } });
    expect(cleanupBatchView(batch(tx("a", "manual-review")), null).progress?.message).toBe("Some cleanup results need verification. Use Requery cleanup results before continuing.");
    expect(cleanupBatchView(batch(tx("a", "success")), null).progress).toMatchObject({ running: false,
      message: "All selected harvest accounts cleaned up. Balances and account rent returned to your wallet." });
    expect(cleanupBatchView(batch(tx("a", "success"), tx("b", "failed")), null).progress?.message).toBe("Some cleanup transactions did not complete. Scan again to retry only the remaining accounts.");
  });
});
