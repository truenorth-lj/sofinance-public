import { describe, expect, it } from "vitest";
import type { CompoundReceipt } from "@sofinance/engine/compound-attempt";
import type { CleanupBatchPrepared } from "@/lib/compound-cleanup-batch-types";
import { cleanupSourceAccounts, signedCleanupBatch, unsignedCleanupBatch } from "./cleanup-batch-validation";

const source = (address: string) => ({ address, seed: "s", mint: "m", program: "p", space: 0 });
const receipt = (wallet: string, ...addresses: string[]) => ({ wallet, positionMint: "mint", sourceSignature: "sig",
  compoundAccounts: addresses.map(source) }) as unknown as CompoundReceipt;
const accounts = (...addresses: string[]) => addresses.map(source) as unknown as CompoundReceipt["compoundAccounts"];

describe("cleanup batch validation", () => {
  it("takes every source of the wallet's receipts and refuses another wallet or a repeated source", () => {
    expect(cleanupSourceAccounts([receipt("w", "a"), receipt("w", "b")], "w").map(account => account.address)).toEqual(["a", "b"]);
    expect(() => cleanupSourceAccounts([receipt("x", "a")], "w")).toThrow("Cleanup sources do not match wallet");
    expect(() => cleanupSourceAccounts([receipt("w", "a"), receipt("w", "a")], "w")).toThrow("Cleanup sources do not match wallet");
  });

  it("refuses a preparation for another wallet, an unknown or repeated closed source, or one that omits a source", () => {
    const receipts = [receipt("w", "a", "b")], selected = accounts("a", "b");
    const prepared = (value: Partial<CleanupBatchPrepared>) => ({ wallet: "w", alreadyClosed: [], transactions: [], ...value }) as CleanupBatchPrepared;
    expect(() => unsignedCleanupBatch(prepared({ wallet: "x" }), "w", receipts, selected)).toThrow("Cleanup preparation mismatch");
    expect(() => unsignedCleanupBatch(prepared({ alreadyClosed: ["z"] }), "w", receipts, selected)).toThrow("Closed source mismatch");
    expect(() => unsignedCleanupBatch(prepared({ alreadyClosed: ["a", "a"] }), "w", receipts, selected)).toThrow("Closed source mismatch");
    expect(() => unsignedCleanupBatch(prepared({ alreadyClosed: ["a"] }), "w", receipts, selected)).toThrow("Cleanup preparation omitted selected accounts");
    expect(unsignedCleanupBatch(prepared({ alreadyClosed: ["a", "b"] }), "w", receipts, selected)).toEqual([]);
  });

  it("refuses a wallet answer with a different number of signed transactions", () => {
    const prepared = { wallet: "w", alreadyClosed: [], transactions: [] } as CleanupBatchPrepared;
    expect(() => signedCleanupBatch([{} as never], [], prepared, "w", () => {})).toThrow("Wallet returned incomplete cleanup signatures");
    expect(signedCleanupBatch([], [], prepared, "w", () => {})).toEqual([]);
  });
});
