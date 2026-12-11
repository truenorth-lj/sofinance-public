import { FIRST_CLICK_DIR, type SortDir, type SortKey } from "@/lib/unified-pools/model";
import type { RhcPoolView } from "../../rhc-univ4-open-panel";

export type OpenRhcRequest = { pool: RhcPoolView };

export type TvlChoice = "any" | "custom" | `${number}`;

/** "$5k", "$10k", "$50k" for the TVL filter presets. */
export const tvlPresetLabel = (usd: number) => usd >= 1_000_000 ? `$${usd / 1_000_000}M` : usd >= 1_000 ? `$${usd / 1_000}k` : `$${usd}`;

/** The custom minimum TVL typed by the user ("$25,000" → 25000); null when empty, negative or not a number. */
export const customTvlValue = (text: string) => {
  const value = Number(text.replace(/[$,\s]/g, ""));
  return text.trim() && Number.isFinite(value) && value >= 0 ? value : null;
};

/** Clicking a column: the same column flips direction, another column starts at its first-click direction. */
export const nextSort = (current: { key: SortKey; dir: SortDir }, key: SortKey): { key: SortKey; dir: SortDir } => current.key === key
  ? { key, dir: current.dir === "asc" ? "desc" : "asc" } : { key, dir: FIRST_CLICK_DIR[key] };
