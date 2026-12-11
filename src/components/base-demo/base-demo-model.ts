import type { ListedPool } from "@/lib/base-stock/types";
import type { BaseVenue } from "@/lib/base-stock/venues";

export type WindowId = "7d" | "30d";

export const VENUES: { id: BaseVenue; label: string }[] = [
  { id: "aerodrome-slipstream", label: "Aerodrome Slipstream" },
  { id: "uniswap-v4", label: "Uniswap v4" },
];

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
export const price = new Intl.NumberFormat("en-US", { maximumFractionDigits: 4 });

export function money(value: number | null): string {
  return value === null ? "—" : usd.format(value);
}

export function shortId(value: string): string {
  return value.length <= 14 ? value : `${value.slice(0, 8)}…${value.slice(-4)}`;
}

export function bestPool(pools: ListedPool[], token: string, venue: BaseVenue): ListedPool | null {
  const rows = pools.filter((pool) => pool.token === token && pool.venue === venue);
  const usdc = rows.filter((pool) => pool.quote === "USDC");
  const candidates = usdc.length ? usdc : rows;
  return candidates.sort((left, right) => right.tvlUsd - left.tvlUsd)[0] ?? null;
}

/** The listed stocks, biggest total TVL first (ties by name). */
export function tokensByTvl(pools: ListedPool[]): string[] {
  const totals = new Map<string, number>();
  for (const pool of pools) totals.set(pool.token, (totals.get(pool.token) ?? 0) + pool.tvlUsd);
  return [...totals.entries()].sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0])).map(([token]) => token);
}
