import type { CompoundAllRowInput } from "@/lib/compound-all/state";
import { COMPOUND_ALL_DEFAULT_SKIP_PREF } from "@/lib/compound-all/skip-threshold";

/** Shared review fixture: three Raydium compounds start checked, GOOGL is under the $0.10 skip, NVDA is out of range. */
export const COMPOUND_ALL_REVIEW_SKIP_PREF = COMPOUND_ALL_DEFAULT_SKIP_PREF;
export const COMPOUND_ALL_REVIEW_SOL_USD = 150;

const row = (
  key: CompoundAllRowInput["key"],
  fields: Omit<CompoundAllRowInput, "key" | "positionId"> & { positionId?: string },
): CompoundAllRowInput => ({ positionId: key.split(":")[1]!, ...fields, key });

export const COMPOUND_ALL_REVIEW_ROWS: CompoundAllRowInput[] = [
  row("raydium-clmm:hood" as CompoundAllRowInput["key"], { dex: "raydium-clmm", flow: "native-harvest", unclaimedFeesUsd: 0.76 }),
  row("raydium-clmm:intc" as CompoundAllRowInput["key"], { dex: "raydium-clmm", flow: "native-harvest", unclaimedFeesUsd: 0.7 }),
  row("raydium-clmm:googl" as CompoundAllRowInput["key"], { dex: "raydium-clmm", flow: "native-harvest", unclaimedFeesUsd: 0.049 }),
  row("raydium-clmm:spcx" as CompoundAllRowInput["key"], { dex: "raydium-clmm", flow: "native-harvest", unclaimedFeesUsd: 0.72 }),
  row("meteora-dlmm:nvda" as CompoundAllRowInput["key"], { dex: "meteora-dlmm", flow: "registry", unclaimedFeesUsd: 0.71, outOfRange: true }),
];

const LABELS: Record<string, { title: string; subtitle?: string }> = {
  "raydium-clmm:hood": { title: "HOOD / USDC" },
  "raydium-clmm:intc": { title: "INTC / USDC" },
  "raydium-clmm:googl": { title: "GOOGL / USDC" },
  "raydium-clmm:spcx": { title: "SPCX / USDC" },
  "meteora-dlmm:nvda": { title: "NVDA / USDC" },
};

export function compoundAllReviewLabelOf(key: string) {
  return LABELS[key] ?? { title: key };
}

/** Production display names from the DEX registry (lookup only — no id comparisons). */
const REVIEW_DEX_DISPLAY: Record<string, string> = {
  "raydium-clmm": "Raydium CLMM",
  "meteora-dlmm": "Meteora",
};

export function compoundAllReviewDexName(dex: string) {
  return REVIEW_DEX_DISPLAY[dex] ?? dex;
}

/** What the setup header must say for this fixture after skip-threshold defaults are applied. */
export const COMPOUND_ALL_REVIEW_APPROVALS = { rows: 3, cleanup: 1, total: 4 } as const;
export const COMPOUND_ALL_REVIEW_CHECKED = [true, true, false, true, false] as const;
