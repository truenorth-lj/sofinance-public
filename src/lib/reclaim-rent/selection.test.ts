import { describe, expect, it } from "vitest";
import type { ReclaimItem } from "./model";
import { defaultSelection, formatRawAmount, lamportsToSol, reconcileSelection, selectionTotals, toggleSelection } from "./selection";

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
