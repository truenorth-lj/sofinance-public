import { describe, expect, it, vi } from "vitest";
import { MIN_SOL_LAMPORTS, NATIVE_SOL_MINT, USDC_MINT } from "@sofinance/engine/ids";

vi.mock("server-only", () => ({}));

const { addSolNeed, assertAddSolBudget } = await import("./add-sol-need.server");
const { SIGNATURE_LAMPORTS } = await import("./solana-step.server");
const { ADD_SIGNATURE_LAMPORTS, CLASSIC_165_BYTE_ATA_RENT_LAMPORTS } = await import("./add-sol-budget");

const RESERVE = BigInt(MIN_SOL_LAMPORTS);
// Server tests use a concrete allowance (two classic 165-byte ATAs). The client Max safety ceiling is separate.
const ALLOWANCE = 2n * CLASSIC_165_BYTE_ATA_RENT_LAMPORTS;
const NEED = ALLOWANCE + SIGNATURE_LAMPORTS + RESERVE;

describe("Add SOL need (shared by Meteora, Orca and Byreal)", () => {
  it("is the swap and token-account allowance, one signature and the MIN_SOL_LAMPORTS reserve", () => {
    expect(SIGNATURE_LAMPORTS).toBe(ADD_SIGNATURE_LAMPORTS);
    expect(addSolNeed(0n)).toBe(SIGNATURE_LAMPORTS + RESERVE);
    expect(addSolNeed(ALLOWANCE)).toBe(NEED);
    expect(RESERVE).toBe(10_000_000n);
  });

  describe("token input", () => {
    const check = (walletLamports: bigint, tokenBalance = 5n) =>
      () => assertAddSolBudget({ inputMint: USDC_MINT, amount: 5n, tokenBalance, walletLamports, allowanceLamports: ALLOWANCE });

    it("passes at exactly the need and refuses one lamport below it", () => {
      expect(check(NEED)).not.toThrow();
      expect(check(NEED - 1n)).toThrowError(expect.objectContaining({ name: "DexError", code: "INSUFFICIENT_FUNDS" }));
    });
    it("a wallet that covers the fees but not the reserve is refused (the gap this closes for Orca and Byreal)", () => {
      expect(check(ALLOWANCE + SIGNATURE_LAMPORTS)).toThrow(/Not enough SOL: this add needs about 0\.0141 SOL \(network fees, temporary swap accounts and a 0\.0100 SOL reserve\); your wallet has 0\.0041 SOL\./);
    });
    it("refuses a token balance below the amount before it talks about SOL", () => {
      expect(check(NEED * 10n, 4n)).toThrowError(expect.objectContaining({ code: "INSUFFICIENT_FUNDS", message: expect.stringMatching(/raw units of the input token/) }));
    });
  });

  describe("native SOL input", () => {
    const AMOUNT = 50_000_000n;
    const check = (walletLamports: bigint) =>
      () => assertAddSolBudget({ inputMint: NATIVE_SOL_MINT, amount: AMOUNT, tokenBalance: 0n, walletLamports, allowanceLamports: ALLOWANCE });

    it("needs the deposit on top of the need: passes at exactly amount + need, refuses one lamport below", () => {
      expect(check(AMOUNT + NEED)).not.toThrow();
      expect(check(AMOUNT + NEED - 1n)).toThrowError(expect.objectContaining({ code: "INSUFFICIENT_FUNDS", message: expect.stringMatching(/^Not enough SOL: this deposit uses 0\.0500 SOL plus about 0\.0141 SOL for network fees, token accounts and the reserve/) }));
    });
    it("a wallet with the deposit and the fees but no reserve is refused", () => {
      expect(check(AMOUNT + ALLOWANCE + SIGNATURE_LAMPORTS)).toThrowError(expect.objectContaining({ code: "INSUFFICIENT_FUNDS" }));
    });
  });
});
