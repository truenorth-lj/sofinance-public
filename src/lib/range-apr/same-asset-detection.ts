import "@/lib/engine-host";

import { matchWrapPairShape } from "@/lib/rwa-pairing";
import { buildSameAssetContext, type SameAssetPairContext } from "./same-asset-presets";

/**
 * Detect if a pool is a same-asset pair and build the context for preset computation.
 * Returns null if not a same-asset pair.
 */
export function detectSameAssetPair(input: {
  symbolA: string;
  symbolB: string;
  tickCurrent: number;
  sqrtPriceX64: string;
  decimalsA: number;
  decimalsB: number;
  tickSpacing: number;
  /** Multiplier for token A (ScaledUiAmount, default 1 for stocks) */
  multiplierA?: number;
  /** Multiplier for token B (ScaledUiAmount, default 1 for stocks) */
  multiplierB?: number;
}): SameAssetPairContext | null {
  const wrap = matchWrapPairShape(input.symbolA, input.symbolB);
  if (!wrap.matched) return null;

  // Default multipliers to 1 for stock pairs (both represent 1 share)
  const multiplierA = input.multiplierA ?? 1;
  const multiplierB = input.multiplierB ?? 1;

  // buildSameAssetContext returns null if market price is invalid
  return buildSameAssetContext({
    tickCurrent: input.tickCurrent,
    sqrtPriceX64: input.sqrtPriceX64,
    decimalsA: input.decimalsA,
    decimalsB: input.decimalsB,
    tickSpacing: input.tickSpacing,
    multiplierA,
    multiplierB,
    wrappedSide: wrap.wrappedSide,
    plainSymbol: wrap.plainSymbol,
    wrappedSymbol: wrap.wrappedSymbol,
  });
}
