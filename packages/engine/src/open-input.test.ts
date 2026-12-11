import { describe, expect, it } from "vitest";
import { NATIVE_SOL_MINT, USDC_MINT, USDT_MINT } from "./ids";
import { openPositionInputAllowed } from "./open-input";
import { assertOpenInputAsset } from "./protocols/raydium/flows/open-state";

const mintA = "mintA111111111111111111111111111111111111111";
const mintB = "mintB111111111111111111111111111111111111111";
const other = "other11111111111111111111111111111111111111";

describe("Raydium open input allowlist", () => {
  it("accepts SOL, USDC, USDT, and either pool mint", () => {
    for (const mint of [NATIVE_SOL_MINT, USDC_MINT, USDT_MINT, mintA, mintB]) {
      expect(openPositionInputAllowed(mint, mintA, mintB)).toBe(true);
      expect(() => assertOpenInputAsset(mint, "token", mintA, mintB)).not.toThrow();
    }
  });

  it("still rejects native input that is not SOL, and any other mint", () => {
    expect(openPositionInputAllowed(other, mintA, mintB)).toBe(false);
    expect(() => assertOpenInputAsset(USDT_MINT, "native", mintA, mintB)).toThrow(/Native SOL mint mismatch/);
    expect(() => assertOpenInputAsset(other, "token", mintA, mintB))
      .toThrow("Open-position input must be SOL, USDC, USDT, or a token in this pool");
  });
});
