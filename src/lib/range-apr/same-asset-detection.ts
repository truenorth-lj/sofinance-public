import "@/lib/engine-host";

import { matchWrapPairShape } from "@/lib/rwa-pairing";
import { logSafeError } from "@/lib/safe-error-log";
import { computeFairPriceBPerA, computePremiumBps, type SameAssetPairContext } from "./same-asset-presets";

/**
 * The fields same-asset detection reads off a `/api/pool-range-apr` payload.
 * `pool.currentPrice` is UI price (B per 1 A). `model.currentSqrt` is a float sqrt of the raw
 * price, not a Q64.64 integer — passing it to `BN` throws.
 */
export type SameAssetRangeApr = {
  pool: {
    tickCurrent: number;
    currentPrice: number;
    decimalsA: number;
    decimalsB: number;
    tickSpacing: number;
  };
};

/**
 * Detect if a pool is a same-asset pair and build the context for preset computation.
 * `marketPriceBPerA` is the UI price (B per 1 A), the same number `/api/rwa-pairs` calls
 * `priceBPerA` and the range-APR payload calls `pool.currentPrice`.
 * Returns null if the symbols are not a wrap pair or the price is not a positive finite number.
 */
export function detectSameAssetPair(input: {
  symbolA: string;
  symbolB: string;
  marketPriceBPerA: number;
  tickCurrent: number;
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
  if (!Number.isFinite(input.marketPriceBPerA) || input.marketPriceBPerA <= 0) return null;
  if (!Number.isFinite(input.tickSpacing) || input.tickSpacing <= 0) return null;

  const multiplierA = input.multiplierA ?? 1;
  const multiplierB = input.multiplierB ?? 1;
  const fairPriceBPerA = computeFairPriceBPerA({
    multiplierA,
    multiplierB,
    wrappedSide: wrap.wrappedSide,
  });
  return {
    marketPriceBPerA: input.marketPriceBPerA,
    fairPriceBPerA,
    premiumBps: computePremiumBps(input.marketPriceBPerA, fairPriceBPerA),
    tickSpacing: input.tickSpacing,
    decimalsA: input.decimalsA,
    decimalsB: input.decimalsB,
    tickCurrent: input.tickCurrent,
    sqrtPriceX64: "",
    wrappedSide: wrap.wrappedSide,
    plainSymbol: wrap.plainSymbol,
    wrappedSymbol: wrap.wrappedSymbol,
  };
}

/** Same-asset context from a range-APR payload. Uses `pool.currentPrice`, never `model.currentSqrt`. */
export function sameAssetContextFromRangeApr(
  symbols: { symbolA: string; symbolB: string; multiplierA?: number; multiplierB?: number },
  apr: SameAssetRangeApr,
): SameAssetPairContext | null {
  return detectSameAssetPair({
    symbolA: symbols.symbolA,
    symbolB: symbols.symbolB,
    marketPriceBPerA: apr.pool.currentPrice,
    tickCurrent: apr.pool.tickCurrent,
    decimalsA: apr.pool.decimalsA,
    decimalsB: apr.pool.decimalsB,
    tickSpacing: apr.pool.tickSpacing,
    multiplierA: symbols.multiplierA,
    multiplierB: symbols.multiplierB,
  });
}

/**
 * Last-resort guard around detection. A throw here must not unmount the open modal;
 * the error is logged so a bad payload is visible instead of a silent empty preset row.
 */
export function readSameAssetContext(
  symbols: { symbolA: string; symbolB: string; multiplierA?: number; multiplierB?: number },
  apr: SameAssetRangeApr,
): SameAssetPairContext | null {
  try {
    return sameAssetContextFromRangeApr(symbols, apr);
  } catch (error) {
    logSafeError(`[same-asset] Detection failed for ${symbols.symbolA}/${symbols.symbolB}`, error);
    return null;
  }
}
