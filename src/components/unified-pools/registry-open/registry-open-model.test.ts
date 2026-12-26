import { describe, expect, it } from "vitest";
import { NATIVE_SOL_MINT } from "@sofinance/engine/ids";
import { OPEN_RANGES_UNAVAILABLE, SOL_NEED_UNKNOWN_COPY, type OpenQuote } from "@/lib/dex/client";
import { OPEN_COPY } from "@/lib/open-copy";
import { assetOptions, fallbackOpenRange, maxFillAmount, openRequestFor, openSolBudget, parseOpenAmount, rangesErrorText, walletHolding, type PresetOption } from "./registry-open-model";
import { headlineRangeFor } from "./same-asset-bands";

const USDC = { id: "usdc-mint", symbol: "USDC", decimals: 6 };
const SOL = { id: NATIVE_SOL_MINT, symbol: "SOL", decimals: 9 };
const preset: PresetOption = { id: "tight", units: 10, priceLower: 0.9, priceUpper: 1.1, available: true, reason: null, apr: "APR unavailable" };
const quote = (sol?: OpenQuote["sol"], blockedReason?: string): OpenQuote => ({
  poolId: "pool", range: { lowerPrice: 1, upperPrice: 2, units: 10 }, steps: 1, rent: null, platformFeeRaw: "0", sol, ...(blockedReason ? { blockedReason } : {}),
});
const parts = { networkFeeLamports: "10", swapAccountsLamports: "20", reserveLamports: "30" };

describe("registry open view model", () => {
  it("parses the amount and names its problem", () => {
    const copy = OPEN_COPY.en;
    expect(parseOpenAmount("", USDC, "5000000", copy)).toEqual({ raw: null, problem: "" });
    expect(parseOpenAmount(" 1.5 ", USDC, "5000000", copy)).toEqual({ raw: 1_500_000n, problem: "" });
    expect(parseOpenAmount("1.1234567", USDC, undefined, copy)).toEqual({ raw: null, problem: copy.modal.decimals(6) });
    expect(parseOpenAmount("0", USDC, undefined, copy).raw).toBeNull();
    expect(parseOpenAmount("6", USDC, "5000000", copy).problem).toBe(copy.modal.notEnough("USDC", "5"));
    expect(copy.modal.notEnough("USDC", "5")).toContain("Lower the amount or add more USDC.");
  });

  it("reads native SOL from the SOL balance only when the venue takes it", () => {
    const balances = { sol: 7n, byMint: { [NATIVE_SOL_MINT]: "3", [USDC.id]: "9" } };
    expect(walletHolding(NATIVE_SOL_MINT, true, balances)).toBe("7");
    expect(walletHolding(NATIVE_SOL_MINT, false, balances)).toBe("3");
    expect(walletHolding(USDC.id, true, balances)).toBe("9");
    expect(walletHolding(NATIVE_SOL_MINT, true, { sol: null, byMint: {} })).toBeUndefined();
  });

  it("builds the request from the strategy, the parity centre or the preset", () => {
    const base = { poolId: "pool", token: USDC, preset, raw: 2n };
    const strategy = { kind: "units" as const, lower: 1, upper: 4 };
    expect(fallbackOpenRange(preset, 100)).toEqual({ kind: "units", lower: 95, upper: 104 });
    expect(fallbackOpenRange(preset, null)).toEqual({ kind: "preset", presetId: "tight" });
    expect(openRequestFor({ ...base, sameAsset: false, strategyUnits: strategy, fallback: fallbackOpenRange(preset, null) }))
      .toEqual({ poolId: "pool", range: { kind: "preset", presetId: "tight" }, input: { token: USDC.id, amountRaw: "2" }, slippageBps: 50 });
    expect(openRequestFor({ ...base, sameAsset: true, strategyUnits: strategy, fallback: fallbackOpenRange(preset, null) })?.range).toEqual(strategy);
    expect(openRequestFor({ ...base, sameAsset: true, strategyUnits: null, fallback: fallbackOpenRange(preset, null) })).toBeNull();
    expect(openRequestFor({ ...base, raw: null, sameAsset: false, strategyUnits: null, fallback: fallbackOpenRange(preset, null) })).toBeNull();
  });

  it("adds the SOL need like the server and blocks an unpriced quote", () => {
    const balances = { sol: 100n, byMint: {} };
    expect(openSolBudget({ quoted: quote(parts), rentLamports: 5n, balances, nativeDeposit: 0n })).toEqual({ solUnknown: null, solNeed: 65n, solDeposit: 0n, solShort: false });
    expect(openSolBudget({ quoted: quote(parts), rentLamports: 5n, balances, nativeDeposit: 40n }).solShort).toBe(true);
    expect(openSolBudget({ quoted: quote(undefined), rentLamports: 5n, balances, nativeDeposit: 0n }).solUnknown).toBe(SOL_NEED_UNKNOWN_COPY);
    expect(openSolBudget({ quoted: quote(undefined, "blocked"), rentLamports: 5n, balances, nativeDeposit: 0n }).solUnknown).toBeNull();
    expect(openSolBudget({ quoted: null, rentLamports: 0n, balances, nativeDeposit: 0n })).toEqual({ solUnknown: null, solNeed: 0n, solDeposit: 0n, solShort: false });
  });

  it("fills Max with the holding, keeping native SOL's own need", () => {
    expect(maxFillAmount(USDC, "1234567", true, 999n)).toBe("1.234567");
    expect(maxFillAmount(SOL, "2000000000", true, 500000000n)).toBe("1.5");
    expect(maxFillAmount(SOL, "100", true, 200n)).toBeNull();
    expect(maxFillAmount(USDC, undefined, true, 0n)).toBeNull();
  });

  it("labels assets and ranges errors", () => {
    expect(assetOptions([USDC, { id: "x", symbol: "", decimals: 0 }], (id) => (id === USDC.id ? "2500000" : undefined)))
      .toEqual([{ id: USDC.id, label: "USDC · 2.5" }, { id: "x", label: "token" }]);
    expect(rangesErrorText(null)).toBeNull();
    expect(rangesErrorText(new Error(OPEN_RANGES_UNAVAILABLE))).toBe(OPEN_RANGES_UNAVAILABLE);
    expect(rangesErrorText(new Error("boom"))).toBe("This pool's price ranges could not be worked out, so it can't be opened right now: boom");
  });

  it("turns strategy bins into exclusive tick bounds for the headline", () => {
    const context = { tickSpacing: 4 } as Parameters<typeof headlineRangeFor>[2];
    expect(headlineRangeFor("bin", { lower: 2, upper: 5 }, context)).toEqual({ tickLower: 8, tickUpper: 24 });
    expect(headlineRangeFor("tick", { lower: 2, upper: 5 }, context)).toEqual({ tickLower: 2, tickUpper: 5 });
    expect(headlineRangeFor("tick", null, context)).toBeNull();
  });
});
