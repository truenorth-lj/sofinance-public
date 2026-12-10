import "@/lib/engine-host";
import "server-only";

import BN from "bn.js";
import { TickUtil } from "@sofinance/engine/protocols/raydium/liquidity-math";
import { resolveOpenRange } from "@sofinance/engine/protocols/raydium/flows/open-range";
import type { RangeAprPresetId } from "./types";

/** Display order: Micro first, then the percent presets, narrow to wide (the canonical candidate order). */
export const RANGE_APR_PRESET_ORDER: readonly RangeAprPresetId[] = ["micro", "tight", "standard", "wide"];

export type PresetTickRange = {
  id: RangeAprPresetId; tickLower: number; tickUpper: number; priceLower: number; priceUpper: number;
};

/** Drops presets that do not widen the range: walking Micro to Wide, an equal width keeps the wider id and a narrower one is dropped. */
export function dedupePresetsByWidth<T extends { id: RangeAprPresetId; tickLower: number; tickUpper: number }>(presets: readonly T[]): T[] {
  const ordered = [...presets].sort((a, b) => RANGE_APR_PRESET_ORDER.indexOf(a.id) - RANGE_APR_PRESET_ORDER.indexOf(b.id));
  const kept: T[] = [];
  for (const preset of ordered) {
    const last = kept.at(-1);
    const width = preset.tickUpper - preset.tickLower;
    if (!last || width > last.tickUpper - last.tickLower) kept.push(preset);
    else if (width === last.tickUpper - last.tickLower) kept[kept.length - 1] = preset;
  }
  return kept;
}

/**
 * Resolves every preset with the SAME function the quote/prepare path uses (`resolveOpenRange`), so the
 * ticks priced by the estimate are exactly the ticks the position would be opened with.
 */
export function resolvePresetRanges(pool: {
  tickCurrent: number; sqrtPriceX64: string; decimalsA: number; decimalsB: number; tickSpacing: number;
}): PresetTickRange[] {
  const currentPrice = TickUtil.sqrtPriceX64ToPrice(
    new BN(pool.sqrtPriceX64), pool.decimalsA, pool.decimalsB,
  ).toNumber();
  return RANGE_APR_PRESET_ORDER.map((id) => {
    const resolved = resolveOpenRange({
      range: { preset: id }, currentPrice, tickCurrent: pool.tickCurrent, sqrtPriceX64: pool.sqrtPriceX64,
      decimalsA: pool.decimalsA, decimalsB: pool.decimalsB, tickSpacing: pool.tickSpacing,
    });
    return {
      id, tickLower: resolved.tickLower, tickUpper: resolved.tickUpper,
      priceLower: resolved.priceLower, priceUpper: resolved.priceUpper,
    };
  });
}
