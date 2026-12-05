import { describe, expect, it } from "vitest";
import { NATIVE_SOL_MINT, USDC_MINT } from "@sofinance/engine/ids";
import { depositInputTokens } from "./add-ui";
import { dexDescriptors } from "./client";

const TSLA = { id: "TSLAqBbv4CNCnzWFeB7LmydAyEiNMJtve7DYKLpdK4S", symbol: "TSLA", decimals: 6 };
const SOL = { id: NATIVE_SOL_MINT, symbol: "SOL", decimals: 9 };
const USDC = { id: USDC_MINT, symbol: "USDC", decimals: 6 };

describe("depositInputTokens", () => {
  it("lists the pool's tokens, then the extra inputs, without repeats", () => {
    expect(depositInputTokens({ poolTokens: true, extra: [USDC] }, { tokenA: TSLA, tokenB: USDC })).toEqual([TSLA, USDC]);
  });

  it("does not offer native SOL for a pool's wrapped-SOL side unless the descriptor lists SOL as an input", () => {
    const position = { tokenA: TSLA, tokenB: SOL };
    expect(depositInputTokens({ poolTokens: true, extra: [USDC] }, position)).toEqual([TSLA, USDC]);
    expect(depositInputTokens({ poolTokens: true, extra: [USDC, SOL] }, position)).toEqual([TSLA, SOL, USDC]);
  });

  it("offers an extra SOL input even when SOL is not a pool token", () => {
    expect(depositInputTokens({ poolTokens: false, extra: [USDC, SOL] }, { tokenA: TSLA, tokenB: USDC })).toEqual([USDC, SOL]);
  });

  it("Raydium (which lists SOL as an extra input) keeps native SOL selectable on a SOL pool; Meteora does not", () => {
    const position = { tokenA: TSLA, tokenB: SOL };
    const ids = (dex: string) => depositInputTokens(dexDescriptors.descriptorFor(dex)!.meta.depositInputs, position).map((token) => token.id);
    expect(ids("raydium-clmm")).toContain(NATIVE_SOL_MINT);
    expect(ids("meteora-dlmm")).not.toContain(NATIVE_SOL_MINT);
  });
});
