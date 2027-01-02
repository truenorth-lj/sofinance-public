import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { issueCleanupRebroadcastPermit, verifyCleanupRebroadcastPermit } from "./cleanup-rebroadcast-permit";

const wallet = "Wallet1111111111111111111111111111111111111";
const signature = "5".repeat(64);

describe("cleanup rebroadcast permit", () => {
  it("binds the HMAC to the wallet, signature and lastValidBlockHeight", () => {
    const permit = issueCleanupRebroadcastPermit("secret", wallet, signature, 100);
    expect(verifyCleanupRebroadcastPermit("secret", wallet, signature, 100, permit)).toBe(true);
    expect(verifyCleanupRebroadcastPermit("secret", wallet, signature, 101, permit)).toBe(false);
    expect(verifyCleanupRebroadcastPermit("secret", wallet, "6".repeat(64), 100, permit)).toBe(false);
    expect(verifyCleanupRebroadcastPermit("other", wallet, signature, 100, permit)).toBe(false);
    expect(verifyCleanupRebroadcastPermit("secret", "Other111111111111111111111111111111111111", signature, 100, permit)).toBe(false);
    expect(verifyCleanupRebroadcastPermit("secret", wallet, signature, 100, "not-a-permit")).toBe(false);
  });
});
