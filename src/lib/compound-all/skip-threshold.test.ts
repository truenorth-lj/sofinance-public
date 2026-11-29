import { describe, expect, it } from "vitest";
import { SIGNATURE_BASE_FEE_LAMPORTS } from "@/lib/cleanup-priority-fee";
import {
  COMPOUND_ALL_COMPOUND_TX_COUNT, COMPOUND_ALL_DEFAULT_SKIP_PREF, COMPOUND_ALL_DEFAULT_SKIP_UNDER_USD,
  COMPOUND_ALL_ESTIMATED_NETWORK_LAMPORTS, COMPOUND_ALL_ESTIMATED_NETWORK_LAMPORTS_MAX,
  COMPOUND_ALL_ESTIMATED_NETWORK_LAMPORTS_MAX_PER_TX, COMPOUND_ALL_ESTIMATED_NETWORK_LAMPORTS_PER_TX,
  COMPOUND_ALL_SKIP_AMOUNT_MAX_USD, compoundAllDefaultSelected, estimatedNetworkCostUsd, feesBelowSkipThreshold,
  feesUnpricedUsd, formatLamportsLabel, formatNetworkCostUsd, initialCompoundAllSelected, loadCompoundAllSkipPref,
  networkCostRangeLabels, normalizeCompoundAllSkipPref, parseCompoundAllSkipPref, persistCompoundAllSkipPref,
  selectedAfterSkipPrefChange, withSkipThreshold,
} from "./skip-threshold";

describe("normalize and persist the skip-under-$X preference", () => {
  it("defaults to on and $0.10", () => {
    expect(COMPOUND_ALL_DEFAULT_SKIP_UNDER_USD).toBe(0.1);
    expect(normalizeCompoundAllSkipPref(undefined)).toEqual({ enabled: true, amountUsd: 0.1 });
    expect(parseCompoundAllSkipPref(null)).toEqual(COMPOUND_ALL_DEFAULT_SKIP_PREF);
    expect(parseCompoundAllSkipPref("not-json")).toEqual(COMPOUND_ALL_DEFAULT_SKIP_PREF);
  });
  it("clamps a finite amount and treats a missing enabled flag as on", () => {
    expect(normalizeCompoundAllSkipPref({ amountUsd: -1 })).toEqual({ enabled: true, amountUsd: 0 });
    expect(normalizeCompoundAllSkipPref({ enabled: false, amountUsd: 2.5 })).toEqual({ enabled: false, amountUsd: 2.5 });
    expect(normalizeCompoundAllSkipPref({ enabled: true, amountUsd: COMPOUND_ALL_SKIP_AMOUNT_MAX_USD + 1 }).amountUsd)
      .toBe(COMPOUND_ALL_SKIP_AMOUNT_MAX_USD);
    expect(normalizeCompoundAllSkipPref({ amountUsd: Number.NaN }).amountUsd).toBe(0.1);
  });
  it("round-trips through storage and survives a missing store", () => {
    const store = new Map<string, string>();
    const storage = { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, value); } };
    persistCompoundAllSkipPref(storage, { enabled: false, amountUsd: 0.25 });
    expect(loadCompoundAllSkipPref(storage)).toEqual({ enabled: false, amountUsd: 0.25 });
    expect(loadCompoundAllSkipPref(null)).toEqual(COMPOUND_ALL_DEFAULT_SKIP_PREF);
    expect(loadCompoundAllSkipPref({ getItem: () => { throw new Error("blocked"); } })).toEqual(COMPOUND_ALL_DEFAULT_SKIP_PREF);
  });
});

describe("feesBelowSkipThreshold and initial selection", () => {
  const on = { enabled: true, amountUsd: 0.1 };
  it("flags only a readable USD figure strictly under the amount, and only when the control is on", () => {
    expect(feesBelowSkipThreshold(0.09, on)).toBe(true);
    expect(feesBelowSkipThreshold(0.1, on)).toBe(false);
    expect(feesBelowSkipThreshold(0, on)).toBe(true);
    expect(feesBelowSkipThreshold(null, on)).toBe(false);
    expect(feesBelowSkipThreshold(undefined, on)).toBe(false);
    expect(feesBelowSkipThreshold(Number.NaN, on)).toBe(false);
    expect(feesBelowSkipThreshold(0.01, { enabled: false, amountUsd: 0.1 })).toBe(false);
  });
  it("treats a missing or non-finite USD price as unpriced, even when a raw amount exists", () => {
    expect(feesUnpricedUsd(null)).toBe(true);
    expect(feesUnpricedUsd(undefined)).toBe(false);
    expect(feesUnpricedUsd(Number.NaN)).toBe(true);
    expect(feesUnpricedUsd(Number.POSITIVE_INFINITY)).toBe(true);
    expect(feesUnpricedUsd(0)).toBe(false);
    expect(feesUnpricedUsd(0.05)).toBe(false);
  });
  it("starts a row unchecked when it is out of range, under the threshold, or unpriced", () => {
    expect(initialCompoundAllSelected(false, false)).toBe(true);
    expect(initialCompoundAllSelected(true, false)).toBe(false);
    expect(initialCompoundAllSelected(false, true)).toBe(false);
    expect(initialCompoundAllSelected(true, true)).toBe(false);
    expect(initialCompoundAllSelected(false, false, true)).toBe(false);
    expect(compoundAllDefaultSelected({ partToWallet: false, unclaimedFeesUsd: null }, on)).toBe(false);
    expect(compoundAllDefaultSelected({ partToWallet: false, unclaimedFeesUsd: 1 }, on)).toBe(true);
    expect(compoundAllDefaultSelected({ partToWallet: false, unclaimedFeesUsd: 0.05 }, on)).toBe(false);
    expect(compoundAllDefaultSelected({ partToWallet: false, unclaimedFeesUsd: 0.05 }, { enabled: false, amountUsd: 0.1 })).toBe(true);
    expect(compoundAllDefaultSelected({ partToWallet: false, unclaimedFeesUsd: null }, { enabled: false, amountUsd: 0.1 })).toBe(false);
  });
  it("keeps a manual check or uncheck when the skip preference changes", () => {
    const raised = { enabled: true, amountUsd: 0.5 };
    const off = { enabled: false, amountUsd: 0.1 };
    // Still at the default: a $0.20 row follows the new cutoff.
    expect(selectedAfterSkipPrefChange({ partToWallet: false, unclaimedFeesUsd: 0.2, selected: true }, raised)).toBe(false);
    // Manually checked a small-fee row: stays checked when the cutoff moves.
    expect(selectedAfterSkipPrefChange({ partToWallet: false, unclaimedFeesUsd: 0.05, selected: true, selectionTouched: true }, raised)).toBe(true);
    // Manually unchecked a large-fee row: stays unchecked when the control is turned off.
    expect(selectedAfterSkipPrefChange({ partToWallet: false, unclaimedFeesUsd: 1, selected: false, selectionTouched: true }, off)).toBe(false);
    // Unpriced stays unchecked by default, but a manual check is kept.
    expect(selectedAfterSkipPrefChange({ partToWallet: false, unclaimedFeesUsd: null, selected: false }, off)).toBe(false);
    expect(selectedAfterSkipPrefChange({ partToWallet: false, unclaimedFeesUsd: null, selected: true, selectionTouched: true }, raised)).toBe(true);
  });
});

describe("static network-cost estimate (no RPC)", () => {
  it("is one compound transaction (Raydium and Meteora today) times the per-tx base + typical floor priority, not rent", () => {
    expect(COMPOUND_ALL_COMPOUND_TX_COUNT).toBe(1);
    expect(COMPOUND_ALL_ESTIMATED_NETWORK_LAMPORTS_PER_TX).toBe(SIGNATURE_BASE_FEE_LAMPORTS + 7_000);
    expect(COMPOUND_ALL_ESTIMATED_NETWORK_LAMPORTS).toBe(
      COMPOUND_ALL_COMPOUND_TX_COUNT * COMPOUND_ALL_ESTIMATED_NETWORK_LAMPORTS_PER_TX,
    );
    expect(COMPOUND_ALL_ESTIMATED_NETWORK_LAMPORTS).toBe(12_000);
    expect(COMPOUND_ALL_ESTIMATED_NETWORK_LAMPORTS_MAX_PER_TX).toBe(SIGNATURE_BASE_FEE_LAMPORTS + 50_000);
    expect(COMPOUND_ALL_ESTIMATED_NETWORK_LAMPORTS_MAX).toBe(55_000);
  });
  it("converts lamports with a live SOL USD price, and formats sub-cent amounts", () => {
    expect(estimatedNetworkCostUsd(null)).toBeNull();
    expect(estimatedNetworkCostUsd(0)).toBeNull();
    expect(estimatedNetworkCostUsd(150)).toBeCloseTo(0.0018, 6); // 12_000 / 1e9 * 150
    expect(estimatedNetworkCostUsd(150, COMPOUND_ALL_ESTIMATED_NETWORK_LAMPORTS_MAX)).toBeCloseTo(0.00825, 6);
    expect(formatNetworkCostUsd(null)).toBe("USD unavailable");
    expect(formatNetworkCostUsd(0.0018)).toBe("$0.0018");
    expect(formatNetworkCostUsd(1.2)).toBe("$1.20");
    expect(formatLamportsLabel(12_000)).toBe("12,000 lamports");
    expect(formatLamportsLabel(55_000)).toBe("55,000 lamports");
    expect(networkCostRangeLabels(150)).toEqual({
      typical: "$0.0018 (12,000 lamports)", max: "55,000 lamports",
    });
    expect(networkCostRangeLabels(null)).toEqual({
      typical: "12,000 lamports", max: "55,000 lamports",
    });
  });
});

describe("withSkipThreshold", () => {
  it("marks only rows whose unclaimed fees are under the amount", () => {
    const stamped = withSkipThreshold([
      { unclaimedFeesUsd: 0.05 }, { unclaimedFeesUsd: 1 }, { unclaimedFeesUsd: null },
    ], { enabled: true, amountUsd: 0.1 });
    expect(stamped.map((row) => row.belowThreshold)).toEqual([true, false, false]);
  });
});
