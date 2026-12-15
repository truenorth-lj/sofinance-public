import { describe, expect, it } from "vitest";
import type { ReclaimItem, ReclaimSweepItem } from "./model";
import { defaultSelection, formatRawAmount, lamportsToSol, netRentLamports, reconcileSelection, selectionTotals, toggleSelection } from "./selection";

const item = (id: string, patch: Partial<ReclaimItem> = {}): ReclaimItem => ({ kind: "close-empty", id, address: id, mint: "M" + id, program: "P", decimals: 6, isAta: true,
  defaultSelected: true, closes: [{ address: id, lamports: 2_039_280, required: true }], rentLamports: 2_039_280, ...patch }) as ReclaimItem;

describe("selection", () => {
  const items = [item("a"), item("b", { defaultSelected: false }), item("c", { rentLamports: 3_078_480 })];

  it("starts with the scan's default ticks", () => {
    expect([...defaultSelection(items)]).toEqual(["a", "c"]);
  });

  it("totals the ticked accounts' rent", () => {
    expect(selectionTotals(items, new Set(["a", "c"]))).toEqual({ count: 2, rentLamports: 5_117_760, sweeps: 0 });
    expect(selectionTotals(items, new Set())).toEqual({ count: 0, rentLamports: 0, sweeps: 0 });
  });

  it("toggles without touching the original set", () => {
    const start = new Set(["a"]);
    expect([...toggleSelection(start, "b")].sort()).toEqual(["a", "b"]);
    expect([...toggleSelection(start, "a")]).toEqual([]);
    expect([...start]).toEqual(["a"]);
  });

  it("keeps the user's choices across a rescan and applies the default to new accounts", () => {
    const previousIds = new Set(["a", "b"]);
    const next = reconcileSelection(new Set(["b"]), previousIds, [item("a"), item("b", { defaultSelected: false }), item("c"), item("d", { defaultSelected: false })]);
    expect([...next].sort()).toEqual(["b", "c"]);
  });

  it("formats raw token amounts and SOL", () => {
    expect(formatRawAmount("2431", 8)).toBe("0.00002431");
    expect(formatRawAmount("100000000", 8)).toBe("1");
    expect(formatRawAmount("123456789", 6)).toBe("123.456789");
    expect(formatRawAmount("17", 0)).toBe("17");
    expect(lamportsToSol(44_546_520)).toBe("0.0445");
    expect(lamportsToSol(44_546_520, 6)).toBe("0.044547");
  });
});

describe("net totals when a sweep needs a new main account", () => {
  const sweep = (id: string, destination: string, patch: Partial<ReclaimSweepItem> = {}): ReclaimSweepItem => ({ kind: "sweep-and-close", id, address: id, mint: "M" + destination,
    program: "P", decimals: 8, defaultSelected: true, closes: [{ address: id, lamports: 3_078_480, required: true }], rentLamports: 3_078_480,
    amount: "10", destination, createDestination: true, destinationRentLamports: 2_074_080, ...patch });

  it("subtracts the new main account's rent from the SOL back", () => {
    const items: ReclaimItem[] = [sweep("s1", "destA"), item("a")];
    expect(selectionTotals(items, new Set(["s1", "a"]))).toEqual({ count: 2, rentLamports: 3_078_480 + 2_039_280 - 2_074_080, sweeps: 1 });
    expect(netRentLamports([sweep("s1", "destA")])).toBe(3_078_480 - 2_074_080);
  });

  it("charges a shared new main account once, and nothing when the main account already exists", () => {
    expect(netRentLamports([sweep("s1", "destA"), sweep("s2", "destA")])).toBe(2 * 3_078_480 - 2_074_080);
    expect(netRentLamports([sweep("s1", "destA"), sweep("s2", "destB")])).toBe(2 * 3_078_480 - 2 * 2_074_080);
    expect(netRentLamports([sweep("s1", "destA", { createDestination: false, destinationRentLamports: undefined })])).toBe(3_078_480);
  });

  it("only counts the new main accounts of the ticked sweeps", () => {
    const items: ReclaimItem[] = [sweep("s1", "destA"), item("a")];
    expect(selectionTotals(items, new Set(["a"])).rentLamports).toBe(2_039_280);
  });
});
