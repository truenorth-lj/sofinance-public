import { describe, expect, it } from "vitest";
import type { CompoundAttempt, CompoundReceipt } from "@sofinance/engine/compound-attempt";
import type { CompoundPositionState } from "@sofinance/engine/compound-types";
import { canStartCompound, compoundErrorView, compoundHasFees, compoundHistoryWarning, reusableSourceSignatures, visibleCompoundRecords } from "./compound-view-model";

const attempt = (wallet: string, positionMint: string, signature: string) => ({ wallet, positionMint, signature }) as CompoundAttempt;
const position = (fees: { a: string; b: string }, rewards: string[] = []) =>
  ({ wallet: "W", positionMint: "M", fees, rewards: rewards.map((estimatedAmount) => ({ estimatedAmount })) }) as unknown as CompoundPositionState;

describe("compound view model", () => {
  it("shows only this wallet and position's records; another position's attempt is history", () => {
    const own = visibleCompoundRecords({ state: position({ a: "0", b: "0" }), preview: null, attempt: attempt("W", "M", "s1"), wallet: "W", positionMint: "M" });
    expect(own.visibleState).not.toBeNull();
    expect(own.visibleAttempt?.signature).toBe("s1");
    expect(own.historyAttempt).toBeNull();
    const other = visibleCompoundRecords({ state: position({ a: "0", b: "0" }), preview: null, attempt: attempt("W", "X", "s2"), wallet: "W", positionMint: "M" });
    expect(other.visibleAttempt).toBeNull();
    expect(other.historyAttempt?.signature).toBe("s2");
    const otherWallet = visibleCompoundRecords({ state: position({ a: "0", b: "0" }), preview: null, attempt: attempt("V", "M", "s3"), wallet: "W", positionMint: "M" });
    expect(otherWallet.visibleAttempt).toBeNull();
    expect(otherWallet.historyAttempt).toBeNull();
  });

  it("reuses only the verified successful receipt and counts it as something to compound", () => {
    const receipts = [{ sourceSignature: "s1" }, { sourceSignature: "s1" }, { sourceSignature: "old" }] as CompoundReceipt[];
    expect(reusableSourceSignatures(receipts, "success", attempt("W", "M", "s1"))).toEqual(["s1"]);
    expect(reusableSourceSignatures(receipts, "pending", attempt("W", "M", "s1"))).toEqual([]);
    expect(compoundHasFees(position({ a: "0", b: "0" }), [])).toBe(false);
    expect(compoundHasFees(position({ a: "0", b: "1" }), [])).toBe(true);
    expect(compoundHasFees(position({ a: "0", b: "0" }, ["5"]), [])).toBe(true);
    expect(compoundHasFees(null, ["s1"])).toBe(true);
  });

  it("starts a compound only when every gate passes", () => {
    const open = { wallet: "W", positionMint: "M", connected: true, cancelPending: false, eligible: true, hasFees: true, externalBlocked: false,
      walletBlocked: false, batchUnresolved: false, batchInvalid: false, positionOpBusy: false, positionOpCancelPending: false, thisPositionUnresolved: false };
    expect(canStartCompound(open)).toBe(true);
    for (const gate of ["cancelPending", "externalBlocked", "walletBlocked", "batchUnresolved", "batchInvalid", "positionOpBusy", "positionOpCancelPending", "thisPositionUnresolved"] as const) {
      expect(canStartCompound({ ...open, [gate]: true }), gate).toBe(false);
    }
    expect(canStartCompound({ ...open, connected: false })).toBe(false);
    expect(canStartCompound({ ...open, positionMint: undefined })).toBe(false);
  });

  it("puts the most serious history warning first", () => {
    expect(compoundHistoryWarning({ storageInvalid: true, thisPositionUnresolved: true, receiptReviewRequired: true })).toMatch(/^Local compound history cannot be verified/);
    expect(compoundHistoryWarning({ storageInvalid: false, thisPositionUnresolved: true, receiptReviewRequired: true })).toMatch(/^A previous compound transaction is unresolved/);
    expect(compoundHistoryWarning({ storageInvalid: false, thisPositionUnresolved: false, receiptReviewRequired: true })).toMatch(/harvest details need verification/);
    expect(compoundHistoryWarning({ storageInvalid: false, thisPositionUnresolved: false, receiptReviewRequired: false })).toBe("");
  });

  it("routes the one error to the slot it belongs to", () => {
    const visible = attempt("W", "M", "s1");
    const onAttempt = compoundErrorView({ errorState: { message: "boom", identity: "W:M", signature: "s1", receiptSignature: null },
      identity: "W:M", wallet: "W", visibleAttempt: visible, historyAttempt: null, batchError: "" });
    expect(onAttempt).toEqual({ error: "boom", recoveryError: null, attemptError: "boom", historyAttemptError: "" });
    const onRecovery = compoundErrorView({ errorState: { message: "paused", identity: "W:X", signature: null, receiptSignature: "r1" },
      identity: "W:M", wallet: "W", visibleAttempt: null, historyAttempt: null, batchError: "" });
    expect(onRecovery).toEqual({ error: "", recoveryError: { sourceSignature: "r1", message: "paused" }, attemptError: "", historyAttemptError: "" });
    const batch = compoundErrorView({ errorState: { message: "", identity: null, signature: null, receiptSignature: null },
      identity: "W:M", wallet: "W", visibleAttempt: null, historyAttempt: null, batchError: "batch failed" });
    expect(batch.error).toBe("batch failed");
  });
});
