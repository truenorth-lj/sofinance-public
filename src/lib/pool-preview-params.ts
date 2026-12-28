import { OPEN_RANGE_UI_PRESETS, type OpenRangePreset } from "@sofinance/engine/open-range-presets";
import { defaultOpenPreviewAmount, isUsdStableMint } from "@/lib/open-preview-amount";
import { firstQueryValue } from "@/lib/public-urls";

type QueryValue = string | string[] | undefined;

/** Named range presets the open / preview UI understands. `custom` is not a deep-link value. */
export type PoolPreviewPreset = Exclude<OpenRangePreset, "custom">;

export type PoolPreviewParams = {
  /** Positive decimal amount from `?amount=`, or null when missing / invalid. */
  amount: string | null;
  /** Known preset from `?preset=`, or null when missing / unknown. */
  preset: PoolPreviewPreset | null;
};

const PREVIEW_PRESET_IDS = new Set<string>(OPEN_RANGE_UI_PRESETS.map((preset) => preset.id));
const POSITIVE_DECIMAL = /^(?:\d+\.?\d*|\.\d+)$/;

/**
 * `?amount=<positive number>`: a finite value greater than 0. Empty, NaN, Infinity, zero, negatives
 * and non-decimal text are ignored.
 */
export function parsePreviewAmountParam(value: QueryValue): string | null {
  const raw = firstQueryValue(value).trim();
  if (!raw || !POSITIVE_DECIMAL.test(raw)) return null;
  const amount = Number(raw);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  return raw;
}

/**
 * `?preset=<preset>`: matches `micro` / `tight` / `standard` / `wide` case-insensitively.
 * Unknown values, including `custom`, are ignored.
 */
export function parsePreviewPresetParam(value: QueryValue): PoolPreviewPreset | null {
  const raw = firstQueryValue(value).trim().toLowerCase();
  return PREVIEW_PRESET_IDS.has(raw) ? raw as PoolPreviewPreset : null;
}

export const EMPTY_POOL_PREVIEW: PoolPreviewParams = { amount: null, preset: null };

/** Parse `?amount=` and `?preset=` from a Next.js searchParams object. */
export function parsePoolPreviewParams(query: { amount?: QueryValue; preset?: QueryValue }): PoolPreviewParams {
  return {
    amount: parsePreviewAmountParam(query.amount),
    preset: parsePreviewPresetParam(query.preset),
  };
}

/**
 * Prefill a deposit amount only when the active input is a USD stablecoin (#704).
 * A deep-linked amount wins over the default `"100"`; otherwise the existing default applies.
 */
export function previewAmountForMint(mint: string | null | undefined, deepLinkAmount: string | null | undefined): string {
  if (!isUsdStableMint(mint)) return "";
  return deepLinkAmount || defaultOpenPreviewAmount(mint);
}

/** Append valid preview params to a path, preserving any query already on it. */
export function appendPoolPreviewParams(path: string, preview: PoolPreviewParams): string {
  if (!preview.amount && !preview.preset) return path;
  const url = new URL(path, "https://sofinance.invalid");
  if (preview.amount) url.searchParams.set("amount", preview.amount);
  if (preview.preset) url.searchParams.set("preset", preview.preset);
  return `${url.pathname}${url.search}`;
}
