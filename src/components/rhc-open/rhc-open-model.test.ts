import type { OpenFlowResult, RhcPoolView, WalletBalances } from "@/lib/dex/evm-client";
import { describe, expect, it } from "vitest";
import {
  formatRhcAmount, formatRhcBalance, isRhcOpenResult, isRhcSignature, parseRhcDepositAmount, rhcFinalizeFailure, rhcFirstStep,
  rhcOpenAssets, rhcOpenHistory, rhcOpenPreviewView, rhcOpenRangeSide, rhcOpenStepView, rhcOpenSubmitDisabled, rhcOpenTicks,
  rhcRangeChange, rhcResponseError, rhcTokenBalance, rhcWalletAccountMatches, type RhcWallet,
} from "./rhc-open-model";

const T0 = "0x4a0E65A3EcceC6dBe60AE065F2e7bb85Fae35eEa", T1 = "0x9B8294F24453379aa87C807ab82bf1d5722153Fc";
const USER = "0x2222222222222222222222222222222222222222";
const pool = (over: Partial<RhcPoolView> = {}) => ({
  poolId: `0x${"ab".repeat(32)}`, status: "listed", tick: -1, price: 1,
  token0: { address: T0, symbol: "SPCX", decimals: 18 }, token1: { address: T1, symbol: "SPCXon", decimals: 6 }, ...over,
}) as RhcPoolView;
const wallet = { address: USER, name: "MetaMask", provider: {} } as unknown as RhcWallet;
const balances = { eth: 10n ** 18n, tokens: { [T0.toLowerCase()]: 15n * 10n ** 17n } } as unknown as WalletBalances;
const withPlan = (state: string, plan: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
  ({ state, plan, ...extra }) as unknown as OpenFlowResult;

describe("rhc open model: formatting", () => {
  it("formats raw amounts with trimmed fractions and full precision for Max", () => {
    expect(formatRhcAmount(1_234_567_890_000_000_000n, 18)).toBe("1.234567");
    expect(formatRhcAmount("2000000000000000000", 18)).toBe("2");
    expect(formatRhcAmount(1_234_567_891_234_567_891n, 18, 18)).toBe("1.234567891234567891");
  });
  it("formats balances: zero, dust and grouped", () => {
    expect(formatRhcBalance(0n)).toBe("0");
    expect(formatRhcBalance(1n)).toBe("<0.000001");
    expect(formatRhcBalance(1_234_500_000n, 6)).toBe("1,234.5");
  });
  it("labels deposit assets with balances once known (missing token = 0)", () => {
    expect(rhcOpenAssets(pool(), null)).toEqual([{ id: "0", label: "SPCX" }, { id: "1", label: "SPCXon" }]);
    expect(rhcOpenAssets(pool(), balances)).toEqual([{ id: "0", label: "SPCX · 1.5" }, { id: "1", label: "SPCXon · 0" }]);
    expect(rhcTokenBalance(balances, { address: T0.toUpperCase() })).toBe(15n * 10n ** 17n);
  });
});

describe("rhc open model: amount and range", () => {
  it("rejects empty, malformed and non-positive amounts with the same copy", () => {
    for (const bad of ["", "abc", "0", "-1"]) expect(() => parseRhcDepositAmount(bad, 18)).toThrow("Enter a valid amount");
    expect(parseRhcDepositAmount(" 1.5 ", 6)).toBe(1_500_000n);
  });
  it("centres ticks on a confirmed override, else the pool tick", () => {
    expect(rhcOpenTicks(pool(), null, 10)).toEqual({ center: -1, tickLower: -11, tickUpper: 9 });
    expect(rhcOpenTicks(pool(), 5, 10)).toEqual({ center: 5, tickLower: -5, tickUpper: 15 });
    expect(rhcOpenTicks(pool({ tick: null }), null, 10)).toBeNull();
  });
  it("flags a moved range only when the prepared plan tick changes the bounds", () => {
    const ticks = { center: -1, tickLower: -11, tickUpper: 9 };
    expect(rhcRangeChange(pool(), 10, ticks, withPlan("needs_signature", { tick: -1 }))).toBeNull();
    expect(rhcRangeChange(pool(), 10, ticks, withPlan("needs_signature", {}))).toBeNull();
    expect(rhcRangeChange(pool(), 10, ticks, { state: "failed", message: "x" } as OpenFlowResult)).toBeNull();
    expect(rhcRangeChange(pool(), 10, ticks, withPlan("needs_signature", { tick: 4 }))).toEqual({
      fromTick: -1, toTick: 4, previous: { tickLower: -11, tickUpper: 9 }, next: { center: 4, tickLower: -6, tickUpper: 14 },
    });
  });
  it("reports where the current tick sits against the pending range", () => {
    const base = { pool: pool(), halfWidth: 10, tickOverride: null, rangeChanged: null, result: null };
    expect(rhcOpenRangeSide(base)).toBe("inside");
    expect(rhcOpenRangeSide({ ...base, result: withPlan("ready", { tick: 50 }) })).toBe("above");
    expect(rhcOpenRangeSide({ ...base, rangeChanged: { fromTick: -1, toTick: -30, previous: { tickLower: -11, tickUpper: 9 }, next: { tickLower: -20, tickUpper: 0 } } })).toBe("below");
    expect(rhcOpenRangeSide({ ...base, pool: pool({ tick: null }) })).toBeNull();
  });
});

describe("rhc open model: responses and wallet checks", () => {
  it("parses flow results and error bodies with the given fallback", () => {
    expect(isRhcOpenResult(null)).toBe(false);
    expect(isRhcOpenResult({ error: "nope" })).toBe(false);
    expect(isRhcOpenResult({ state: "failed", message: "x" } as OpenFlowResult)).toBe(true);
    expect(rhcResponseError({ error: "nope" }, "Preview failed")).toBe("nope");
    expect(rhcResponseError({}, "Preview failed")).toBe("Preview failed");
    expect(rhcResponseError(null, "Finalize failed")).toBe("Finalize failed");
  });
  it("maps expired finalize failures to the signature-expired copy", () => {
    expect(rhcFinalizeFailure("Permit expired")).not.toBe("Permit expired");
    expect(rhcFinalizeFailure("price moved")).toBe("price moved");
  });
  it("starts at approve only when an approval transaction is needed", () => {
    expect(rhcFirstStep({ state: "needs_signature", approvalTx: {} } as unknown as OpenFlowResult)).toBe("approve");
    expect(rhcFirstStep({ state: "needs_signature", approvalTx: null } as unknown as OpenFlowResult)).toBe("sign");
    expect(rhcFirstStep({ state: "failed", message: "x" } as OpenFlowResult)).toBeNull();
  });
  it("matches eth_accounts case-insensitively and validates signatures", () => {
    expect(rhcWalletAccountMatches([USER.toUpperCase().replace("0X", "0x")], USER)).toBe(true);
    expect(rhcWalletAccountMatches(["0x3333333333333333333333333333333333333333"], USER)).toBe(false);
    expect(rhcWalletAccountMatches([], USER)).toBe(false);
    expect(rhcWalletAccountMatches(null, USER)).toBe(false);
    expect(isRhcSignature(`0x${"a".repeat(130)}`)).toBe(true);
    expect(isRhcSignature(`0x${"a".repeat(129)}`)).toBe(false);
    expect(isRhcSignature(42)).toBe(false);
  });
  it("treats unreadable stored attempts as invalid history", () => {
    expect(rhcOpenHistory(null, null)).toEqual({ attempt: null, invalid: false });
    expect(rhcOpenHistory("unreadable", wallet)).toEqual({ attempt: null, invalid: true });
  });
});

describe("rhc open model: view gates", () => {
  it("hides the live step while busy, pending or after a wallet change", () => {
    const result = { state: "needs_signature", approvalTx: {} } as unknown as OpenFlowResult;
    expect(rhcOpenStepView({ result, step: "approve", busy: false, hasPending: false, walletChanged: false })).toEqual({ needsApproval: true, current: "approve" });
    for (const gate of [{ busy: true }, { hasPending: true }, { walletChanged: true }]) {
      expect(rhcOpenStepView({ result, step: "approve", busy: false, hasPending: false, walletChanged: false, ...gate }).current).toBeNull();
    }
    expect(rhcOpenStepView({ result: null, step: null, busy: false, hasPending: false, walletChanged: false }).needsApproval).toBe(false);
  });
  it("disables Preview without a wallet, while busy/pending, off-list, without a tick, or with an unconfirmed range", () => {
    const base = { wallet, busy: false, hasPending: false, walletChanged: false, pool: pool(), rangeChanged: null };
    expect(rhcOpenSubmitDisabled(base)).toBe(false);
    for (const over of [{ wallet: null }, { busy: true }, { hasPending: true }, { walletChanged: true }, { pool: pool({ status: "delisted" } as Partial<RhcPoolView>) },
      { pool: pool({ tick: null }) }, { rangeChanged: { fromTick: 0, toTick: 1, previous: { tickLower: 0, tickUpper: 1 }, next: { tickLower: 1, tickUpper: 2 } } }]) {
      expect(rhcOpenSubmitDisabled({ ...base, ...over })).toBe(true);
    }
  });
  it("picks deposit / counter tokens and the gas figure for the preview", () => {
    const sim = { state: "needs_signature", plan: { depositToken: T1.toLowerCase() }, simulation: { gasUsed: "412345" } } as unknown as Exclude<OpenFlowResult, { state: "failed" }>;
    const view = rhcOpenPreviewView(sim, pool());
    expect([view.tokenIn.symbol, view.tokenOut.symbol, view.gas, view.simulatedOnly]).toEqual(["SPCXon", "SPCX", "412345", true]);
    const est = { state: "ready", plan: { depositToken: T0 }, gas: { limit: "500000" } } as unknown as Exclude<OpenFlowResult, { state: "failed" }>;
    expect(rhcOpenPreviewView(est, pool())).toMatchObject({ gas: "500000", simulatedOnly: false });
  });
});
