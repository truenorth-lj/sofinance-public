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

/**
 * SOL that comes back to the wallet from items: the rent of what they close, less the rent of every main account
 * the transactions have to create for a sweep. A destination shared by several sweeps is created, and paid for, once.
 */
export function netRentLamports(items: readonly ReclaimItem[]): number {
  const created = new Map<string, number>();
  for (const item of items) if (isSweep(item) && item.createDestination) created.set(item.destination, item.destinationRentLamports ?? 0);
  return totalRentLamports(items) - [...created.values()].reduce((sum, rent) => sum + rent, 0);
}

export const selectionTotals = (items: readonly ReclaimItem[], selected: ReadonlySet<string>) => {
  const chosen = selectedItems(items, selected);
  return { count: chosen.length, rentLamports: netRentLamports(chosen), sweeps: chosen.filter(isSweep).length };
};

/** Raw token amount as a plain decimal string (no grouping, trailing zeros trimmed). */
export function formatRawAmount(raw: string, decimals: number): string {
  if (!decimals) return raw;
  const padded = raw.padStart(decimals + 1, "0");
  const whole = padded.slice(0, -decimals), fraction = padded.slice(-decimals).replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : whole;
}

export const lamportsToSol = (lamports: number, digits = 4) => (lamports / 1e9).toFixed(digits);
