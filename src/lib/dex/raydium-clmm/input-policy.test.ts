import { describe, expect, it } from "vitest";
import { NATIVE_SOL_MINT, USDC_MINT, USDT_MINT } from "@sofinance/engine/ids";
import { depositInputTokens } from "../add-ui";
import { SOLANA_DEPOSIT_EXTRA_INPUTS } from "../deposit-inputs";
import { raydiumClmmDescriptor } from "./descriptor";
import { assertRaydiumAddInput, raydiumAddReadOptions, RAYDIUM_INPUT_UNSUPPORTED_MESSAGE } from "./input-policy";

const MINT_A = "SPCXxPoolTokenAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
const MINT_B = "SPCXxPoolTokenBBBBBBBBBBBBBBBBBBBBBBBBBBBB";
const OTHER = "OtherMintNotOnTheListXXXXXXXXXXXXXXXXXXXXX";
const pool = { mintA: MINT_A, mintB: MINT_B };
const run = (inputMint: string, inputKind: "native" | "token" = "token") => () => assertRaydiumAddInput(pool, { inputMint, inputKind });

describe("Raydium add input allowlist", () => {
  it.each([["pool token A", MINT_A], ["pool token B", MINT_B], ["USDC", USDC_MINT], ["USDT", USDT_MINT]])("allows %s", (_name, mint) => {
    expect(run(mint)).not.toThrow();
  });
  it("allows native SOL, and the wrapped-SOL mint as a token input", () => {
    expect(run(NATIVE_SOL_MINT, "native")).not.toThrow();
    expect(run(NATIVE_SOL_MINT, "token")).not.toThrow();
  });
  it("allows SOL when SOL is itself a pool side", () => {
    expect(() => assertRaydiumAddInput({ mintA: NATIVE_SOL_MINT, mintB: MINT_B }, { inputMint: NATIVE_SOL_MINT, inputKind: "native" })).not.toThrow();
  });
  it.each([["an arbitrary mint", OTHER], ["the system program", "11111111111111111111111111111111"], ["an empty mint", ""]])("refuses %s with INPUT_TOKEN_UNSUPPORTED", (_name, mint) => {
    expect(run(mint)).toThrowError(expect.objectContaining({ name: "DexError", code: "INPUT_TOKEN_UNSUPPORTED", message: RAYDIUM_INPUT_UNSUPPORTED_MESSAGE }));
    expect(run(mint, "native")).toThrowError(expect.objectContaining({ code: "INPUT_TOKEN_UNSUPPORTED" }));
  });
  it("is the same list the Add panel offers: pool tokens plus the shared SOL, USDC and USDT inputs", () => {
    const offered = depositInputTokens(raydiumClmmDescriptor.meta.depositInputs, { tokenA: { id: MINT_A, symbol: null, decimals: 6 }, tokenB: { id: MINT_B, symbol: null, decimals: 6 } }).map((token) => token.id);
    expect(offered.sort()).toEqual([MINT_A, MINT_B, ...SOLANA_DEPOSIT_EXTRA_INPUTS.map((token) => token.id)].sort());
    for (const id of offered) expect(run(id)).not.toThrow();
  });
  it("hands the state read a policy bound to this selection, with the display prices left off", () => {
    const options = raydiumAddReadOptions({ inputMint: OTHER, inputKind: "token" });
    expect(options.displayPrices).toBe(false);
    expect(() => options.inputPolicy!(pool)).toThrowError(expect.objectContaining({ code: "INPUT_TOKEN_UNSUPPORTED" }));
    expect(() => raydiumAddReadOptions({ inputMint: USDT_MINT, inputKind: "token" }).inputPolicy!(pool)).not.toThrow();
  });
});
