import { SIGNATURE_BASE_FEE_LAMPORTS, CLEANUP_PRIORITY_FLOOR_MICROLAMPORTS, CLEANUP_UNITS_MAX } from "@/lib/cleanup-priority-fee";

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
 * price and max units. Temporary harvest-account rent is refunded by the end-of-run cleanup and
 * is not included. Rent for a new wallet token account (Meteora, if one has to be created) and
 * a first-time protocol-fee ATA is also not included. Wallets may add a higher priority fee
 * (capped at 0.01 SOL elsewhere). Swap legs, when present, share that one transaction.
 */
export const COMPOUND_ALL_DEFAULT_SKIP_UNDER_USD = 0.1;
export const COMPOUND_ALL_SKIP_PREF_KEY = "sofinance:compound-all-skip-under:v1";
export const COMPOUND_ALL_SKIP_AMOUNT_MAX_USD = 1_000_000;

/** Raydium and Meteora each compound in one signed transaction today. */
export const COMPOUND_ALL_COMPOUND_TX_COUNT = 1;
/** floor(CLEANUP_UNITS_MAX * CLEANUP_PRIORITY_FLOOR_MICROLAMPORTS / 1e6) + signature base, for one transaction. */
export const COMPOUND_ALL_ESTIMATED_NETWORK_LAMPORTS_PER_TX =
  SIGNATURE_BASE_FEE_LAMPORTS + Math.floor(CLEANUP_UNITS_MAX * CLEANUP_PRIORITY_FLOOR_MICROLAMPORTS / 1_000_000);
/** Static per-row network estimate: tx count × per-transaction lamports. */
export const COMPOUND_ALL_ESTIMATED_NETWORK_LAMPORTS =
  COMPOUND_ALL_COMPOUND_TX_COUNT * COMPOUND_ALL_ESTIMATED_NETWORK_LAMPORTS_PER_TX;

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

/** Out-of-range (part of the fees go to the wallet) and under-threshold rows start unchecked. */
export function initialCompoundAllSelected(partToWallet: boolean, belowThreshold: boolean): boolean {
  return !partToWallet && !belowThreshold;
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
