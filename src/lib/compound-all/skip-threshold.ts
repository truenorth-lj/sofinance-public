import { SIGNATURE_BASE_FEE_LAMPORTS, CLEANUP_PRIORITY_FLOOR_MICROLAMPORTS, CLEANUP_PRIORITY_MAX_LAMPORTS, CLEANUP_UNITS_MAX } from "@/lib/cleanup-priority-fee";

/**
 * Skip-small-fees for Compound all (LJ 11/29): a single editable USD threshold, on by default.
 * A fixed $0.10 is the simplest default: one number to persist and show, independent of a live SOL
 * price, and a bit above a typical Solana compound's network cost (fractions of a cent). "Below
 * estimated network cost" would make the cutoff different on every row and would need a price
 * before the default made sense.
 *
 * Network cost is a static estimate (no per-row RPC). Both the Raydium native-harvest compound
 * (harvest + optional swap + add in one transaction) and the Meteora registry compound
 * (claim + add, no swap, one transaction) are a single signed transaction, so the estimate is
 * one signature base fee plus a typical compute-budget priority at the harvest-close floor
 * price and max units. That 12,000-lamport figure is a floor, not a p75 sample. The harvest-close
 * priority cap (#547) is 50,000 lamports, so one compound can cost up to 55,000 lamports
 * (base + cap). The wallet may also add a priority fee (relayed sends are capped at 0.01 SOL
 * elsewhere). Temporary harvest-account rent is refunded by the end-of-run cleanup and is not
 * included. Rent for a new wallet token account (Meteora, if one has to be created) and a
 * first-time protocol-fee ATA is also not included. Swap legs, when present, share that one
 * transaction.
 */
export const COMPOUND_ALL_DEFAULT_SKIP_UNDER_USD = 0.1;
export const COMPOUND_ALL_SKIP_PREF_KEY = "sofinance:compound-all-skip-under:v1";
export const COMPOUND_ALL_SKIP_AMOUNT_MAX_USD = 1_000_000;

/** Raydium and Meteora each compound in one signed transaction today. */
export const COMPOUND_ALL_COMPOUND_TX_COUNT = 1;
/** floor(CLEANUP_UNITS_MAX * CLEANUP_PRIORITY_FLOOR_MICROLAMPORTS / 1e6) + signature base, for one transaction. */
export const COMPOUND_ALL_ESTIMATED_NETWORK_LAMPORTS_PER_TX =
  SIGNATURE_BASE_FEE_LAMPORTS + Math.floor(CLEANUP_UNITS_MAX * CLEANUP_PRIORITY_FLOOR_MICROLAMPORTS / 1_000_000);
/** Static per-row typical (floor) network estimate: tx count × per-transaction lamports. */
export const COMPOUND_ALL_ESTIMATED_NETWORK_LAMPORTS =
  COMPOUND_ALL_COMPOUND_TX_COUNT * COMPOUND_ALL_ESTIMATED_NETWORK_LAMPORTS_PER_TX;
/** Signature base + #547 harvest-close priority cap, for one transaction. */
export const COMPOUND_ALL_ESTIMATED_NETWORK_LAMPORTS_MAX_PER_TX =
  SIGNATURE_BASE_FEE_LAMPORTS + CLEANUP_PRIORITY_MAX_LAMPORTS;
/** Upper bound of the static per-row range: tx count × (base + priority cap). */
export const COMPOUND_ALL_ESTIMATED_NETWORK_LAMPORTS_MAX =
  COMPOUND_ALL_COMPOUND_TX_COUNT * COMPOUND_ALL_ESTIMATED_NETWORK_LAMPORTS_MAX_PER_TX;

export type CompoundAllSkipPref = { enabled: boolean; amountUsd: number };

export const COMPOUND_ALL_DEFAULT_SKIP_PREF: CompoundAllSkipPref = {
  enabled: true, amountUsd: COMPOUND_ALL_DEFAULT_SKIP_UNDER_USD,
};

export function normalizeCompoundAllSkipPref(pref: Partial<CompoundAllSkipPref> | null | undefined): CompoundAllSkipPref {
  const enabled = pref?.enabled !== false;
  const amount = typeof pref?.amountUsd === "number" && Number.isFinite(pref.amountUsd) ? pref.amountUsd : COMPOUND_ALL_DEFAULT_SKIP_UNDER_USD;
  const amountUsd = Math.min(COMPOUND_ALL_SKIP_AMOUNT_MAX_USD, Math.max(0, amount));
  return { enabled, amountUsd };
}

export function parseCompoundAllSkipPref(raw: string | null | undefined): CompoundAllSkipPref {
  if (!raw) return { ...COMPOUND_ALL_DEFAULT_SKIP_PREF };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return { ...COMPOUND_ALL_DEFAULT_SKIP_PREF };
    const record = parsed as { enabled?: unknown; amountUsd?: unknown };
    return normalizeCompoundAllSkipPref({
      enabled: record.enabled !== false,
      amountUsd: typeof record.amountUsd === "number" ? record.amountUsd : COMPOUND_ALL_DEFAULT_SKIP_UNDER_USD,
    });
  } catch {
    return { ...COMPOUND_ALL_DEFAULT_SKIP_PREF };
  }
}

export function loadCompoundAllSkipPref(storage: Pick<Storage, "getItem"> | null | undefined): CompoundAllSkipPref {
  try { return parseCompoundAllSkipPref(storage?.getItem(COMPOUND_ALL_SKIP_PREF_KEY) ?? null); }
  catch { return { ...COMPOUND_ALL_DEFAULT_SKIP_PREF }; }
}

export function persistCompoundAllSkipPref(storage: Pick<Storage, "setItem"> | null | undefined, pref: CompoundAllSkipPref): void {
  try { storage?.setItem(COMPOUND_ALL_SKIP_PREF_KEY, JSON.stringify(normalizeCompoundAllSkipPref(pref))); }
  catch { /* storage unavailable: the control still works for this view */ }
}

/** True only when the skip control is on and a readable unclaimed-fees USD figure is strictly under the amount. */
export function feesBelowSkipThreshold(unclaimedFeesUsd: number | null | undefined, pref: CompoundAllSkipPref): boolean {
  if (!pref.enabled) return false;
  if (typeof unclaimedFeesUsd !== "number" || !Number.isFinite(unclaimedFeesUsd) || unclaimedFeesUsd < 0) return false;
  if (!Number.isFinite(pref.amountUsd) || pref.amountUsd < 0) return false;
  return unclaimedFeesUsd < pref.amountUsd;
}

/** True when a USD figure was supplied but is not a readable price (`null` or non-finite). Omitted (`undefined`) is not unpriced. */
export function feesUnpricedUsd(unclaimedFeesUsd: number | null | undefined): boolean {
  if (unclaimedFeesUsd === undefined) return false;
  return typeof unclaimedFeesUsd !== "number" || !Number.isFinite(unclaimedFeesUsd);
}

/** Out-of-range, under-threshold, and unpriced-USD rows start unchecked. */
export function initialCompoundAllSelected(partToWallet: boolean, belowThreshold: boolean, unpricedUsd = false): boolean {
  return !partToWallet && !belowThreshold && !unpricedUsd;
}

/** Default checkbox for one row under this skip preference (out-of-range, under-threshold, or unpriced). */
export function compoundAllDefaultSelected(
  row: { partToWallet: boolean; unclaimedFeesUsd?: number | null }, pref: CompoundAllSkipPref,
): boolean {
  return initialCompoundAllSelected(
    row.partToWallet, feesBelowSkipThreshold(row.unclaimedFeesUsd, pref), feesUnpricedUsd(row.unclaimedFeesUsd),
  );
}

/**
 * Changing the skip amount or toggle re-applies defaults only on rows that are still at their previous
 * default, so a manual check or uncheck is kept.
 */
export function selectedAfterSkipPrefChange(
  row: { partToWallet: boolean; unclaimedFeesUsd?: number | null; selected: boolean; selectionTouched?: boolean },
  pref: CompoundAllSkipPref,
): boolean {
  if (row.selectionTouched) return row.selected;
  return compoundAllDefaultSelected(row, pref);
}

export function estimatedNetworkCostUsd(solUsd: number | null | undefined, lamports = COMPOUND_ALL_ESTIMATED_NETWORK_LAMPORTS): number | null {
  if (typeof solUsd !== "number" || !Number.isFinite(solUsd) || solUsd <= 0) return null;
  if (!Number.isSafeInteger(lamports) || lamports < 0) return null;
  const usd = lamports / 1e9 * solUsd;
  return Number.isFinite(usd) && usd >= 0 ? usd : null;
}

/** Sub-cent network costs need more than two decimals; missing price stays a clear "unavailable". */
export function formatNetworkCostUsd(usd: number | null | undefined): string {
  if (usd === null || usd === undefined || !Number.isFinite(usd) || usd < 0) return "USD unavailable";
  if (usd === 0) return "$0.00";
  if (usd < 0.01) return `$${usd.toFixed(4).replace(/0+$/, "").replace(/\.$/, "")}`;
  return `$${usd.toFixed(2)}`;
}

/** Stamp `belowThreshold` on checklist inputs so `createCompoundAllState` can default each checkbox. */
export function withSkipThreshold<T extends { unclaimedFeesUsd?: number | null }>(
  rows: readonly T[], pref: CompoundAllSkipPref,
): (T & { belowThreshold: boolean })[] {
  return rows.map((row) => ({ ...row, belowThreshold: feesBelowSkipThreshold(row.unclaimedFeesUsd, pref) }));
}

/** Locale-stable thousands separators for lamport counts in copy. */
export function formatLamportsLabel(lamports: number): string {
  return `${Math.trunc(lamports).toLocaleString("en-US")} lamports`;
}

/** Typical and cap labels for the network-cost footnote (USD when a SOL price is available). */
export function networkCostRangeLabels(solUsd: number | null | undefined): { typical: string; max: string } {
  const typicalUsd = estimatedNetworkCostUsd(solUsd, COMPOUND_ALL_ESTIMATED_NETWORK_LAMPORTS);
  const typical = typicalUsd !== null
    ? `${formatNetworkCostUsd(typicalUsd)} (${formatLamportsLabel(COMPOUND_ALL_ESTIMATED_NETWORK_LAMPORTS)})`
    : formatLamportsLabel(COMPOUND_ALL_ESTIMATED_NETWORK_LAMPORTS);
  return { typical, max: formatLamportsLabel(COMPOUND_ALL_ESTIMATED_NETWORK_LAMPORTS_MAX) };
}
