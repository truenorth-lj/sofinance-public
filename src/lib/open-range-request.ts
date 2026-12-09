import type { OpenRangePreset } from "@sofinance/engine/open-range-presets";

/**
 * Fields the Raydium open quote and prepare accept.
 * Custom sends min and max. A same-asset strategy sends the displayed ticks.
 * A named preset with neither keeps the server's percent or micro rule, and prices are not sent.
 */
export function openRangeRequestFields(input: {
  rangePreset: OpenRangePreset;
  centerOnParity?: boolean;
  minPrice?: string;
  maxPrice?: string;
  tickLower?: number | null;
  tickUpper?: number | null;
}): {
  rangePreset: OpenRangePreset;
  centerOnParity?: boolean;
  minPrice?: string;
  maxPrice?: string;
  tickLower?: number;
  tickUpper?: number;
} {
  const base = { rangePreset: input.rangePreset, centerOnParity: input.centerOnParity };
  if (input.rangePreset === "custom") {
    return { ...base, minPrice: input.minPrice ?? "", maxPrice: input.maxPrice ?? "" };
  }
  const lower = input.tickLower;
  const upper = input.tickUpper;
  if (typeof lower === "number" && typeof upper === "number" && Number.isInteger(lower) && Number.isInteger(upper)) {
    return { ...base, tickLower: lower, tickUpper: upper };
  }
  return base;
}
