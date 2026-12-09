import "@/lib/engine-host";

import BN from "bn.js";
import { TickUtil } from "@sofinance/engine/protocols/raydium/liquidity-math";
import { uiPriceBPerAFromTick } from "@sofinance/engine/position-performance-math";
import { exactTickFromUiPrice, usableTickBounds } from "@sofinance/engine/range-apr/tick-math";
import { microRangeFromExactTick, nearestBoundary } from "@sofinance/engine/range-apr/micro-range";
import {
  averageClose, coverageShare, hasEnoughHistory, narrowestCenteredBand,
} from "./historical-coverage";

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
export type CenteredStrategy = "market-centered" | "fair-centered" | "cover-both";

/** `historical-average` centres on the average hourly close. The other three stay selectable. */
export type SameAssetPresetStrategy = CenteredStrategy | "historical-average";

/** Width buttons the open form offers. `micro` is ±2 steps; the others are basis-point half-widths. */
export type SameAssetWidth = "micro" | "tight" | "standard" | "wide";

export type SameAssetBand = { tickLower: number; tickUpper: number; priceLower: number; priceUpper: number };

const WIDTH_HALF_BPS: Record<Exclude<SameAssetWidth, "micro">, number> = { tight: 5, standard: 30, wide: 100 };

function pricesOf(tickLower: number, tickUpper: number, decimalsA: number, decimalsB: number): SameAssetBand {
  return {
    tickLower,
    tickUpper,
    priceLower: uiPriceBPerAFromTick(tickLower, decimalsA, decimalsB),
    priceUpper: uiPriceBPerAFromTick(tickUpper, decimalsA, decimalsB),
  };
}

/** Micro on a CLMM grid: ±2 tick-spacing steps around the centre price. */
export function centeredMicro(centerPrice: number, decimalsA: number, decimalsB: number, tickSpacing: number): SameAssetBand {
  const micro = microRangeFromExactTick(exactTickFromUiPrice(centerPrice, decimalsA, decimalsB), tickSpacing);
  return pricesOf(micro.tickLower, micro.tickUpper, decimalsA, decimalsB);
}

/** Cover-both micro: the span of fair and market, plus 2 tick spacings on each side. */
function coverMicro(context: SameAssetPairContext): SameAssetBand {
  const span = computeCoverBothRange(context, 0);
  const pad = 2 * context.tickSpacing;
  const bounds = usableTickBounds(context.tickSpacing);
  let tickLower = Math.max(bounds.min, span.tickLower - pad);
  let tickUpper = Math.min(bounds.max, span.tickUpper + pad);
  tickLower = Math.floor(tickLower / context.tickSpacing) * context.tickSpacing;
  tickUpper = Math.ceil(tickUpper / context.tickSpacing) * context.tickSpacing;
  if (tickLower >= tickUpper) tickUpper = tickLower + context.tickSpacing;
  return pricesOf(tickLower, tickUpper, context.decimalsA, context.decimalsB);
}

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
  strategy: CenteredStrategy,
): Record<SameAssetWidth, SameAssetBand> {
  const { marketPriceBPerA, fairPriceBPerA, decimalsA, decimalsB, tickSpacing } = context;
  const center = strategy === "fair-centered" ? fairPriceBPerA : marketPriceBPerA;
  const band = (halfWidthBps: number) => strategy === "cover-both"
    ? computeCoverBothRange(context, halfWidthBps)
    : computeCenteredRange(center, halfWidthBps, decimalsA, decimalsB, tickSpacing);
  return {
    tight: band(WIDTH_HALF_BPS.tight),
    standard: band(WIDTH_HALF_BPS.standard),
    wide: band(WIDTH_HALF_BPS.wide),
    micro: strategy === "cover-both"
      ? coverMicro(context)
      : centeredMicro(center, decimalsA, decimalsB, tickSpacing),
  };
}

/**
 * One band for the width button and the strategy the user (or the default) picked.
 * `custom` has no strategy band. `micro` is included, so a Best = Micro click still has a range.
 */
/** Snap an explicit price band onto the tick grid, the same way cover-both snaps its span. */
export function snapPriceBand(
  priceLower: number,
  priceUpper: number,
  decimalsA: number,
  decimalsB: number,
  tickSpacing: number,
): SameAssetBand {
  const lowerTick = exactTickFromUiPrice(priceLower, decimalsA, decimalsB);
  const upperTick = exactTickFromUiPrice(priceUpper, decimalsA, decimalsB);
  const bounds = usableTickBounds(tickSpacing);
  const tickLower = Math.max(bounds.min, Math.floor(lowerTick / tickSpacing) * tickSpacing);
  let tickUpper = Math.min(bounds.max, Math.ceil(upperTick / tickSpacing) * tickSpacing);
  if (tickLower >= tickUpper) tickUpper = tickLower + tickSpacing;
  return pricesOf(tickLower, tickUpper, decimalsA, decimalsB);
}

export type HistoricalBand = SameAssetBand & {
  coverage: number;
  /** Prices before the tick snap. Bin venues snap these, then clamp to their position cap. */
  rawLower: number;
  rawUpper: number;
  center: number;
};

export const COVERAGE_FRACTION = { tight: 0.5, standard: 0.8, wide: 0.95 } as const;

/**
 * Tick-snapped bands around the average close. Tight / Standard / Wide cover 50% / 80% / 95%
 * before the snap; `coverage` is the share the snapped range actually contains. Micro stays ±2 steps.
 * Null when the closes have no positive average.
 */
export function historicalPresetBands(
  spec: { decimalsA: number; decimalsB: number; tickSpacing: number },
  closes: readonly number[],
): Record<SameAssetWidth, HistoricalBand> | null {
  const center = averageClose(closes);
  if (center === null) return null;
  const { decimalsA, decimalsB, tickSpacing } = spec;
  const fromRaw = (rawLower: number, rawUpper: number, snapped: SameAssetBand): HistoricalBand => ({
    ...snapped,
    coverage: coverageShare(closes, snapped.priceLower, snapped.priceUpper),
    rawLower,
    rawUpper,
    center,
  });
  const micro = centeredMicro(center, decimalsA, decimalsB, tickSpacing);
  const covered = (fraction: number) => {
    const raw = narrowestCenteredBand(closes, center, fraction);
    return fromRaw(raw.priceLower, raw.priceUpper, snapPriceBand(raw.priceLower, raw.priceUpper, decimalsA, decimalsB, tickSpacing));
  };
  return {
    micro: fromRaw(micro.priceLower, micro.priceUpper, micro),
    tight: covered(COVERAGE_FRACTION.tight),
    standard: covered(COVERAGE_FRACTION.standard),
    wide: covered(COVERAGE_FRACTION.wide),
  };
}

export function sameAssetRangeFor(
  context: SameAssetPairContext,
  strategy: SameAssetPresetStrategy,
  width: string,
  closes?: readonly number[] | null,
): (SameAssetBand & { coverage?: number }) | null {
  if (width !== "micro" && width !== "tight" && width !== "standard" && width !== "wide") return null;
  if (strategy === "historical-average") {
    return closes?.length ? historicalPresetBands(context, closes)?.[width] ?? null : null;
  }
  return generateSameAssetPresets(context, strategy)[width];
}

/**
 * Decide the default preset strategy for a same-asset pair.
 * - If premium is small (<5 bps), use market-centered (fair and market are essentially the same).
 * - If premium is moderate (5-50 bps), use cover-both (span both prices).
 * - If premium is large (>50 bps), use market-centered (trade where the action is).
 */
/**
 * Default strategy. Historical average (7d) when at least three days of hourly closes exist;
 * otherwise the premium rule: under 5 bps or over 50 bps is market-centred, 5–50 bps is cover-both.
 */
export function defaultSameAssetStrategy(premiumBps: number, historyHours = 0): SameAssetPresetStrategy {
  if (hasEnoughHistory(historyHours)) return "historical-average";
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
      return "Centered on 1:1: only collects fees if the price reverts to fair value.";
    case "cover-both":
      return "Spans fair and market: captures trades in both directions, wider than market-centered alone.";
    case "historical-average":
      return "Centred on the average hourly close over the selected window.";
  }
}
