import { describe, expect, it } from "vitest";
import { CANCEL_CHECK_PENDING_COPY } from "@/lib/tx-pipeline";
import type { OpenInputAsset } from "./open-input-assets";
import { openActionBlockedReason, openFormError, openSubmitStage, openWalletBlockedReason, parseOpenAmount } from "./open-form-model";

const usdc = { mint: "USDC", kind: "token", decimals: 6, eligible: true, supported: true, balance: "1000000" } as unknown as OpenInputAsset;
const base = { swapRecoveryInvalid: false, swapRecoveryError: "", cancelPending: false, unconfirmedSwap: false, openPending: false,
  pendingSwap: false, connected: true, rangePreset: "standard" as const, minPrice: "", maxPrice: "", formError: "",
  walletBlockedReason: null, quoteLoading: false, hasQuote: true, fresh: true, quoteError: "", parsedAmount: 1n };

describe("open form model", () => {
  it("parses only an eligible asset's valid amount", () => {
    expect(parseOpenAmount("1.5", usdc)).toBe(1_500_000n);
    expect(parseOpenAmount("", usdc)).toBeNull();
    expect(parseOpenAmount("abc", usdc)).toBeNull();
    expect(parseOpenAmount("1", { ...usdc, eligible: false })).toBeNull();
  });

  it("reports form errors", () => {
    expect(openFormError({ amount: "abc", selectedAsset: usdc, parsedAmount: null, rangePreset: "standard", minPrice: "", maxPrice: "" })).toBe("Enter a valid amount");
    expect(openFormError({ amount: "1", selectedAsset: usdc, parsedAmount: 1n, rangePreset: "custom", minPrice: "1", maxPrice: "" })).toBe("Enter a custom min and max price (B per 1 A)");
    expect(openFormError({ amount: "1", selectedAsset: usdc, parsedAmount: 1n, rangePreset: "standard", minPrice: "", maxPrice: "" })).toBe("");
  });

  it("shows this modal's stage first, then a pending open, then this pool's outcome", () => {
    expect(openSubmitStage({ operationStage: "wallet", pending: true, loaded: true, samePool: true, status: "pending" })).toBe("wallet");
    expect(openSubmitStage({ operationStage: null, pending: true, loaded: true, samePool: false, status: "pending" })).toBe("pending");
    expect(openSubmitStage({ operationStage: null, pending: false, loaded: true, samePool: true, status: "failed" })).toBe("failed");
    expect(openSubmitStage({ operationStage: null, pending: false, loaded: true, samePool: false, status: "failed" })).toBeNull();
  });

  it("explains why the wallet cannot fund an open", () => {
    expect(openWalletBlockedReason({ connected: false, selectedAsset: null, inputAssets: [], pair: null })).toBe("Connect a wallet to create a position");
    expect(openWalletBlockedReason({ connected: true, selectedAsset: null, inputAssets: [], pair: { mintA: "A", mintB: "B" } }))
      .toBe("No eligible SOL, USDC, USDT, or pool token in this wallet");
    expect(openWalletBlockedReason({ connected: true, selectedAsset: usdc, inputAssets: [usdc], pair: { mintA: "A", mintB: "B" } })).toBeNull();
  });

  it("blocks the action in priority order", () => {
    expect(openActionBlockedReason(base)).toBeNull();
    expect(openActionBlockedReason({ ...base, cancelPending: true, unconfirmedSwap: true })).toBe(CANCEL_CHECK_PENDING_COPY);
    expect(openActionBlockedReason({ ...base, unconfirmedSwap: true })).toBe("Check the original SOL swap before opening again");
    expect(openActionBlockedReason({ ...base, pendingSwap: true, walletBlockedReason: "x" })).toBeNull();
    expect(openActionBlockedReason({ ...base, quoteLoading: true, fresh: false })).toBe("Fetching quote…");
    expect(openActionBlockedReason({ ...base, hasQuote: false })).toBe("Waiting for quote…");
    expect(openActionBlockedReason({ ...base, fresh: false })).toBe("Quote expired, refreshing…");
    expect(openActionBlockedReason({ ...base, parsedAmount: null })).toBe("Enter an amount to get a quote");
  });
});
