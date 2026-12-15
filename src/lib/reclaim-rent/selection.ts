import { isSweep, totalRentLamports, type ReclaimItem } from "./model";

/** What the dialog starts with: every item its scan marked default-selected (all closable accounts except USDC and USDT). */
export const defaultSelection = (items: readonly ReclaimItem[]): Set<string> => new Set(items.filter((item) => item.defaultSelected).map((item) => item.id));

export const selectedItems = (items: readonly ReclaimItem[], selected: ReadonlySet<string>): ReclaimItem[] => items.filter((item) => selected.has(item.id));

export const toggleSelection = (selected: ReadonlySet<string>, id: string): Set<string> => {
  const next = new Set(selected);
  if (!next.delete(id)) next.add(id);
  return next;
};

/** Keeps the user's ticks across a rescan: ids still listed stay as they were, new ids follow the default. */
export function reconcileSelection(previous: ReadonlySet<string>, previousIds: ReadonlySet<string>, items: readonly ReclaimItem[]): Set<string> {
  return new Set(items.filter((item) => previousIds.has(item.id) ? previous.has(item.id) : item.defaultSelected).map((item) => item.id));
}

export const selectionTotals = (items: readonly ReclaimItem[], selected: ReadonlySet<string>) => {
  const chosen = selectedItems(items, selected);
  return { count: chosen.length, rentLamports: totalRentLamports(chosen), sweeps: chosen.filter(isSweep).length };
};

/** Raw token amount as a plain decimal string (no grouping, trailing zeros trimmed). */
export function formatRawAmount(raw: string, decimals: number): string {
  if (!decimals) return raw;
  const padded = raw.padStart(decimals + 1, "0");
  const whole = padded.slice(0, -decimals), fraction = padded.slice(-decimals).replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : whole;
}

export const lamportsToSol = (lamports: number, digits = 4) => (lamports / 1e9).toFixed(digits);
