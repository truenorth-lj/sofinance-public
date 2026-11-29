import { describe, expect, it } from "vitest";
import { SIGNATURE_BASE_FEE_LAMPORTS } from "@/lib/cleanup-priority-fee";
import {
  COMPOUND_ALL_COMPOUND_TX_COUNT, COMPOUND_ALL_DEFAULT_SKIP_PREF, COMPOUND_ALL_DEFAULT_SKIP_UNDER_USD,
  COMPOUND_ALL_ESTIMATED_NETWORK_LAMPORTS, COMPOUND_ALL_ESTIMATED_NETWORK_LAMPORTS_PER_TX,
  COMPOUND_ALL_SKIP_AMOUNT_MAX_USD, estimatedNetworkCostUsd, feesBelowSkipThreshold, formatNetworkCostUsd,
  initialCompoundAllSelected, loadCompoundAllSkipPref, normalizeCompoundAllSkipPref, parseCompoundAllSkipPref,
  persistCompoundAllSkipPref, withSkipThreshold,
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
  it("starts a row unchecked when it is out of range or under the threshold", () => {
    expect(initialCompoundAllSelected(false, false)).toBe(true);
    expect(initialCompoundAllSelected(true, false)).toBe(false);
    expect(initialCompoundAllSelected(false, true)).toBe(false);
    expect(initialCompoundAllSelected(true, true)).toBe(false);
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
  });
  it("converts lamports with a live SOL USD price, and formats sub-cent amounts", () => {
    expect(estimatedNetworkCostUsd(null)).toBeNull();
    expect(estimatedNetworkCostUsd(0)).toBeNull();
    expect(estimatedNetworkCostUsd(150)).toBeCloseTo(0.0018, 6); // 12_000 / 1e9 * 150
    expect(formatNetworkCostUsd(null)).toBe("USD unavailable");
    expect(formatNetworkCostUsd(0.0018)).toBe("$0.0018");
    expect(formatNetworkCostUsd(1.2)).toBe("$1.20");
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
