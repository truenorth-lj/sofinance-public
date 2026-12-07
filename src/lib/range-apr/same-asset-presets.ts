import "@/lib/engine-host";

import BN from "bn.js";
import { TickUtil } from "@sofinance/engine/protocols/raydium/liquidity-math";
import { uiPriceBPerAFromTick } from "@sofinance/engine/position-performance-math";
import { exactTickFromUiPrice, usableTickBounds } from "@sofinance/engine/range-apr/tick-math";
import { nearestBoundary } from "@sofinance/engine/range-apr/micro-range";

/**
 * Same-asset pair context for range preset computation. Includes the market price, the fair 1:1 price,
 * and metadata for identifying which token is the wrapped one.
 */
export type SameAssetPairContext = {
  /** On-chain pool price (B per A), from sqrtPriceX64 or active bin. */
  marketPriceBPerA: number;
  /** Fair 1:1 price (B per A), accounting for multipliers and quote orientation. */
  fairPriceBPerA: number;
  /** Premium (+) or discount (-) in basis points: (market - fair) / fair × 10,000. */
  premiumBps: number;
  /** Pool tick spacing. */
  tickSpacing: number;
  /** Token decimals. */
  decimalsA: number;
  decimalsB: number;
  /** Current on-chain tick. */
  tickCurrent: number;
  /** Current on-chain sqrt price. */
  sqrtPriceX64: string;
  /** Which side is wrapped: "A" or "B". */
  wrappedSide: "A" | "B";
  /** Symbol of the plain token. */
  plainSymbol: string;
  /** Symbol of the wrapped token. */
  wrappedSymbol: string;
};

/**
 * Compute the fair 1:1 price for a same-asset pair, accounting for token orientation and multipliers.
 * For stock pairs (SPCX/SPCXx), both have multiplier 1, so fair = 1 regardless of quote direction.
 * For SOL/LST pairs, fair = lstMultiplier / solMultiplier (always 1 / lstRate in SOL/hSOL orientation).
 */
export function computeFairPriceBPerA(input: {
  multiplierA: number;
  multiplierB: number;
  wrappedSide: "A" | "B";
}): number {
  const { multiplierA, multiplierB } = input;
  if (!Number.isFinite(multiplierA) || multiplierA <= 0 || !Number.isFinite(multiplierB) || multiplierB <= 0) {
    throw new Error("Token multipliers must be positive finite numbers");
  }
  // Fair price = multiplierA / multiplierB (the exchange rate that preserves underlying value).
  // For SPCX/SPCXx: 1 / 1 = 1. For SOL/hSOL: 1 / hsolRate < 1.
  return multiplierA / multiplierB;
}

/**
 * Compute premium/discount in basis points: (market - fair) / fair × 10,000.
 * Positive = premium (market above fair), negative = discount (market below fair).
 */
export function computePremiumBps(marketPrice: number, fairPrice: number): number {
  if (!Number.isFinite(marketPrice) || marketPrice <= 0 || !Number.isFinite(fairPrice) || fairPrice <= 0) {
    // Return 0 premium when prices are invalid (graceful degradation)
    return 0;
  }
  return ((marketPrice - fairPrice) / fairPrice) * 10_000;
}

/**
 * Build a SameAssetPairContext from pool state and pair metadata.
 */
export function buildSameAssetContext(input: {
  tickCurrent: number;
  sqrtPriceX64: string;
  decimalsA: number;
  decimalsB: number;
  tickSpacing: number;
  multiplierA: number;
  multiplierB: number;
  wrappedSide: "A" | "B";
  plainSymbol: string;
  wrappedSymbol: string;
}): SameAssetPairContext | null {
  // Q64.64 is an integer string. A float (range-APR `model.currentSqrt`) is not this field; BN throws on the decimal point.
  if (!/^[0-9]+$/.test(input.sqrtPriceX64)) return null;
  const marketPriceBPerA = TickUtil.sqrtPriceX64ToPrice(
    new BN(input.sqrtPriceX64),
    input.decimalsA,
    input.decimalsB,
  ).toNumber();

  // Return null if market price is invalid (graceful degradation)
  if (!Number.isFinite(marketPriceBPerA) || marketPriceBPerA <= 0) {
    return null;
  }

  const fairPriceBPerA = computeFairPriceBPerA({
    multiplierA: input.multiplierA,
    multiplierB: input.multiplierB,
    wrappedSide: input.wrappedSide,
  });

  const premiumBps = computePremiumBps(marketPriceBPerA, fairPriceBPerA);

  return {
    marketPriceBPerA,
    fairPriceBPerA,
    premiumBps,
    tickSpacing: input.tickSpacing,
    decimalsA: input.decimalsA,
    decimalsB: input.decimalsB,
    tickCurrent: input.tickCurrent,
    sqrtPriceX64: input.sqrtPriceX64,
    wrappedSide: input.wrappedSide,
    plainSymbol: input.plainSymbol,
    wrappedSymbol: input.wrappedSymbol,
  };
}

/**
 * Compute a range centered on a given price with a specified half-width in bps.
 * Returns ticks aligned to tickSpacing, clamped to usable bounds.
 */
export function computeCenteredRange(
  centerPrice: number,
  halfWidthBps: number,
  decimalsA: number,
  decimalsB: number,
  tickSpacing: number,
): { tickLower: number; tickUpper: number; priceLower: number; priceUpper: number } {
  const fraction = halfWidthBps / 10_000;
  const priceLower = centerPrice * (1 - fraction);
  const priceUpper = centerPrice * (1 + fraction);

  const centerTick = exactTickFromUiPrice(centerPrice, decimalsA, decimalsB);
  const alignedCenter = nearestBoundary(centerTick, tickSpacing);
  
  const lowerTick = exactTickFromUiPrice(priceLower, decimalsA, decimalsB);
  const upperTick = exactTickFromUiPrice(priceUpper, decimalsA, decimalsB);
  
  const halfWidth = Math.floor((upperTick - lowerTick) / 2);
  const bounds = usableTickBounds(tickSpacing);
  
  let tickLower = Math.max(bounds.min, alignedCenter - halfWidth);
  let tickUpper = Math.min(bounds.max, alignedCenter + halfWidth);
  
  // Ensure ticks are aligned
  tickLower = Math.floor(tickLower / tickSpacing) * tickSpacing;
  tickUpper = Math.ceil(tickUpper / tickSpacing) * tickSpacing;
  
  // Ensure tickUpper > tickLower
  if (tickLower >= tickUpper) {
    tickUpper = tickLower + tickSpacing;
  }

  return {
    tickLower,
    tickUpper,
    priceLower: uiPriceBPerAFromTick(tickLower, decimalsA, decimalsB),
    priceUpper: uiPriceBPerAFromTick(tickUpper, decimalsA, decimalsB),
  };
}

/**
 * Compute a range that covers both the fair (1:1) price and the market price, plus a buffer.
 * The range spans from min(fair, market) - buffer to max(fair, market) + buffer.
 */
export function computeCoverBothRange(
  context: SameAssetPairContext,
  bufferBps: number,
): { tickLower: number; tickUpper: number; priceLower: number; priceUpper: number } {
  const { fairPriceBPerA, marketPriceBPerA, decimalsA, decimalsB, tickSpacing } = context;
  
  const minPrice = Math.min(fairPriceBPerA, marketPriceBPerA);
  const maxPrice = Math.max(fairPriceBPerA, marketPriceBPerA);
  
  const bufferFraction = bufferBps / 10_000;
  const priceLower = minPrice * (1 - bufferFraction);
  const priceUpper = maxPrice * (1 + bufferFraction);
  
  const lowerTick = exactTickFromUiPrice(priceLower, decimalsA, decimalsB);
  const upperTick = exactTickFromUiPrice(priceUpper, decimalsA, decimalsB);
  const bounds = usableTickBounds(tickSpacing);
  
  const tickLower = Math.max(bounds.min, Math.floor(lowerTick / tickSpacing) * tickSpacing);
  let tickUpper = Math.min(bounds.max, Math.ceil(upperTick / tickSpacing) * tickSpacing);
  
  if (tickLower >= tickUpper) {
    tickUpper = tickLower + tickSpacing;
  }

  return {
    tickLower,
    tickUpper,
    priceLower: uiPriceBPerAFromTick(tickLower, decimalsA, decimalsB),
    priceUpper: uiPriceBPerAFromTick(tickUpper, decimalsA, decimalsB),
  };
}

/**
 * Preset strategy for same-asset pairs.
 */
export type SameAssetPresetStrategy = "market-centered" | "fair-centered" | "cover-both";

/**
 * Generate range presets for a same-asset pair.
 * - market-centered: centered on the current market price
 * - fair-centered: centered on the 1:1 fair price
 * - cover-both: spans both prices with a buffer
 * 
 * Each strategy returns tight/standard/wide variants with different half-widths.
 */
export function generateSameAssetPresets(
  context: SameAssetPairContext,
  strategy: SameAssetPresetStrategy,
): {
  tight: { tickLower: number; tickUpper: number; priceLower: number; priceUpper: number };
  standard: { tickLower: number; tickUpper: number; priceLower: number; priceUpper: number };
  wide: { tickLower: number; tickUpper: number; priceLower: number; priceUpper: number };
} {
  const { marketPriceBPerA, fairPriceBPerA, decimalsA, decimalsB, tickSpacing } = context;

  if (strategy === "market-centered") {
    return {
      tight: computeCenteredRange(marketPriceBPerA, 5, decimalsA, decimalsB, tickSpacing),
      standard: computeCenteredRange(marketPriceBPerA, 30, decimalsA, decimalsB, tickSpacing),
      wide: computeCenteredRange(marketPriceBPerA, 100, decimalsA, decimalsB, tickSpacing),
    };
  } else if (strategy === "fair-centered") {
    return {
      tight: computeCenteredRange(fairPriceBPerA, 5, decimalsA, decimalsB, tickSpacing),
      standard: computeCenteredRange(fairPriceBPerA, 30, decimalsA, decimalsB, tickSpacing),
      wide: computeCenteredRange(fairPriceBPerA, 100, decimalsA, decimalsB, tickSpacing),
    };
  } else {
    // cover-both
    return {
      tight: computeCoverBothRange(context, 5),
      standard: computeCoverBothRange(context, 30),
      wide: computeCoverBothRange(context, 100),
    };
  }
}

/**
 * Decide the default preset strategy for a same-asset pair.
 * - If premium is small (<5 bps), use market-centered (fair and market are essentially the same).
 * - If premium is moderate (5-50 bps), use cover-both (span both prices).
 * - If premium is large (>50 bps), use market-centered (trade where the action is).
 */
export function defaultSameAssetStrategy(premiumBps: number): SameAssetPresetStrategy {
  const absPremium = Math.abs(premiumBps);
  if (absPremium < 5) return "market-centered";
  if (absPremium <= 50) return "cover-both";
  return "market-centered";
}

/**
 * Format premium/discount for display: "+5.4 bps" or "−3.2 bps".
 */
export function formatPremiumBps(bps: number): string {
  const sign = bps >= 0 ? "+" : "−";
  const abs = Math.abs(bps);
  return `${sign}${abs.toFixed(1)} bps`;
}

/**
 * Short explanation of a same-asset preset strategy's trade-off.
 */
export function strategyExplanation(strategy: SameAssetPresetStrategy): string {
  switch (strategy) {
    case "market-centered":
      return "Narrow range around market price: higher fee share, but goes out of range if the premium drifts.";
    case "fair-centered":
      return "Centered on 1:1: only earns fees if the price reverts to fair value.";
    case "cover-both":
      return "Spans fair and market: captures trades in both directions, wider than market-centered alone.";
  }
}
