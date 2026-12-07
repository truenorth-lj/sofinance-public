import { matchWrapPairShape } from "@/lib/rwa-pairing";
import type { UnifiedPool } from "@/lib/unified-pools/model";

type PairLabelSource = Pick<UnifiedPool, "pairLabel">;

function joinPairParts(parts: string[], sep: string): string {
  return parts.map((part) => part.trim()).filter(Boolean).join(sep);
}

/**
 * Canonical App pair name, re-joined with `sep`.
 * `pool.pairLabel` is already in display order: Solana is wrapped/plain, RHC is Robinhood-first.
 */
export function poolPairLabel(pool: PairLabelSource, sep = "/"): string {
  return joinPairParts(pool.pairLabel.split("/"), sep);
}

/**
 * Same canonical order as App cards when only two symbols are available
 * (wrapped/plain when the symbols form a wrap pair; otherwise the given order).
 */
export function poolPairLabelFromSymbols(symbolA: string, symbolB: string, sep = "/"): string {
  const wrap = matchWrapPairShape(symbolA, symbolB);
  const parts = wrap.matched ? [wrap.wrappedSymbol, wrap.plainSymbol] : [symbolA, symbolB];
  return joinPairParts(parts, sep);
}

/** An adaptive-fee pool's tier is its base fee; the DEX moves the charged fee with volatility. */
export const adaptiveFeeTierLabel = (tier: string) => `${tier} base (adaptive)`;

/** Hundredths of a basis point, so a 0.5 bps tier stays 0.5 instead of rounding to 1. */
function formatBps(bps: number): string {
  const shown = Math.round(bps * 100) / 100;
  const text = Number.isInteger(shown) ? String(shown) : shown.toFixed(2).replace(/0+$/, "");
  return `${text} bps`;
}

/** Fee tier in the App card style, e.g. "5 bps"; an adaptive-fee pool reads "4 bps base (adaptive)". */
export function poolFeeTierLabel(bps: number, adaptive?: boolean): string;
export function poolFeeTierLabel(bps: number | null | undefined, adaptive?: boolean): string | null;
export function poolFeeTierLabel(bps: number | null | undefined, adaptive = false): string | null {
  if (bps === null || bps === undefined || !Number.isFinite(bps) || bps < 0) return null;
  const tier = formatBps(bps);
  return adaptive ? adaptiveFeeTierLabel(tier) : tier;
}
