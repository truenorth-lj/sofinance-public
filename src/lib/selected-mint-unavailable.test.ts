import { describe, expect, it } from "vitest";
import { isMintUnavailableError, MINT_UNAVAILABLE_MESSAGE } from "./selected-mint-unavailable";

describe("isMintUnavailableError", () => {
  it("matches the engine missing-mint / token-program mismatch message", () => {
    expect(isMintUnavailableError(new Error(MINT_UNAVAILABLE_MESSAGE))).toBe(true);
  });

  it("does not match other selected-state failures", () => {
    expect(isMintUnavailableError(new Error("Pool vault does not exist"))).toBe(false);
    expect(isMintUnavailableError(new Error("Wallet does not currently hold this Raydium CLMM position NFT"))).toBe(false);
    expect(isMintUnavailableError("Pool asset or NFT mint does not exist or token program mismatch")).toBe(false);
  });
});
