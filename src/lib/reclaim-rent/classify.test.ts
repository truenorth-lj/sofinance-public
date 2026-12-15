import { describe, expect, it } from "vitest";
import { classifyTokenAccount, selectedByDefault, type TokenAccountFacts } from "./classify";
import { USDC_MINT, USDT_MINT } from "./model";

const WALLET = "3SBfuWVR9cRLaGrHof9eLESeVQcDkUfLf9TRf3nwQTNv";
const INTCX = "iNTCy1WnQKv7mVG5kbAcmB9D3RGQBEsGEqyYTJsBA6K";
const base = (patch: Partial<TokenAccountFacts> = {}): TokenAccountFacts => ({
  address: "Acct1111111111111111111111111111111111111111", wallet: WALLET, owner: WALLET, mint: INTCX, amount: 0n, decimals: 8, state: "initialized",
  isNative: false, delegate: null, closeAuthority: null, extensions: [], withheld: 0n, isAta: false, seededByWallet: true,
  mintRules: { transferHookProgram: null, transferFeeBps: 0, paused: false }, destination: { exists: true, usable: true }, ...patch });

describe("classifyTokenAccount", () => {
  it("closes an empty account as is", () => {
    expect(classifyTokenAccount(base())).toEqual({ action: "close-empty" });
    expect(classifyTokenAccount(base({ isAta: true, seededByWallet: null, mintRules: null, destination: null }))).toEqual({ action: "close-empty" });
  });

  it("sweeps dust out of a temporary account this wallet created, then closes it", () => {
    expect(classifyTokenAccount(base({ amount: 2431n }))).toEqual({ action: "sweep" });
    expect(classifyTokenAccount(base({ amount: 5n, extensions: ["transferHookAccount", "pausableAccount", "immutableOwner"] }))).toEqual({ action: "sweep" });
  });

  it("never closes a main account that holds a balance", () => {
    expect(classifyTokenAccount(base({ amount: 10n, isAta: true }))).toEqual({ action: "keep", reason: "holds-balance" });
    expect(classifyTokenAccount(base({ amount: 10n, isAta: true, mint: USDC_MINT }))).toEqual({ action: "keep", reason: "holds-balance" });
  });

  it("keeps a balance it cannot prove the wallet created, or cannot move safely", () => {
    expect(classifyTokenAccount(base({ amount: 10n, seededByWallet: false }))).toEqual({ action: "keep", reason: "holds-balance" });
    expect(classifyTokenAccount(base({ amount: 10n, seededByWallet: null }))).toEqual({ action: "keep", reason: "unverified-origin" });
    expect(classifyTokenAccount(base({ amount: 10n, mintRules: null }))).toEqual({ action: "keep", reason: "unverified-origin" });
    expect(classifyTokenAccount(base({ amount: 10n, mintRules: { transferHookProgram: "Hook1111111111111111111111111111111111111111", transferFeeBps: 0, paused: false } }))).toEqual({ action: "keep", reason: "transfer-hook" });
    expect(classifyTokenAccount(base({ amount: 10n, mintRules: { transferHookProgram: null, transferFeeBps: 25, paused: false } }))).toEqual({ action: "keep", reason: "transfer-fee" });
    expect(classifyTokenAccount(base({ amount: 10n, mintRules: { transferHookProgram: null, transferFeeBps: 0, paused: true } }))).toEqual({ action: "keep", reason: "paused" });
    expect(classifyTokenAccount(base({ amount: 10n, destination: { exists: true, usable: false } }))).toEqual({ action: "keep", reason: "destination-unusable" });
    expect(classifyTokenAccount(base({ amount: 10n, destination: null }))).toEqual({ action: "keep", reason: "destination-unusable" });
  });

  it("allows a destination that does not exist yet (the transaction creates it)", () => {
    expect(classifyTokenAccount(base({ amount: 10n, destination: { exists: false, usable: true } }))).toEqual({ action: "sweep" });
  });

  it("keeps a position NFT, so an open position keeps working", () => {
    expect(classifyTokenAccount(base({ amount: 1n, decimals: 0, isAta: true }))).toEqual({ action: "keep", reason: "position-nft" });
    expect(classifyTokenAccount(base({ amount: 1n, decimals: 0, seededByWallet: false }))).toEqual({ action: "keep", reason: "position-nft" });
  });

  it("keeps frozen, delegated, foreign-authority and unknown-extension accounts", () => {
    expect(classifyTokenAccount(base({ state: "frozen" }))).toEqual({ action: "keep", reason: "frozen" });
    expect(classifyTokenAccount(base({ delegate: "Dele1111111111111111111111111111111111111111" }))).toEqual({ action: "keep", reason: "delegate" });
    expect(classifyTokenAccount(base({ closeAuthority: "Other111111111111111111111111111111111111111" }))).toEqual({ action: "keep", reason: "close-authority" });
    expect(classifyTokenAccount(base({ owner: "Other111111111111111111111111111111111111111" }))).toEqual({ action: "keep", reason: "close-authority" });
    expect(classifyTokenAccount(base({ extensions: ["nonTransferableAccount"] }))).toEqual({ action: "keep", reason: "unsupported-extension" });
  });

  it("keeps an empty account that still has fees withheld, and a wSOL account with a balance", () => {
    expect(classifyTokenAccount(base({ withheld: 3n }))).toEqual({ action: "keep", reason: "withheld-fees" });
    expect(classifyTokenAccount(base({ amount: 5_000n, isNative: true, mint: "So11111111111111111111111111111111111111112", isAta: true }))).toEqual({ action: "keep", reason: "native-balance" });
  });
});

describe("selectedByDefault", () => {
  it("unticks the USDC and USDT main accounts only", () => {
    expect(selectedByDefault({ mint: USDC_MINT, isAta: true })).toBe(false);
    expect(selectedByDefault({ mint: USDT_MINT, isAta: true })).toBe(false);
    expect(selectedByDefault({ mint: INTCX, isAta: true })).toBe(true);
    expect(selectedByDefault({ mint: USDC_MINT, isAta: false })).toBe(true);
  });
});
