import { isSolHsolMintPair } from "@sofinance/engine/hsol-rate";
import { isBtcPool, isCuratedCryptoPool, isLstPool } from "@/lib/pool-metrics/same-stock-pair";

/** Same-stock pools: the open-range checkbox still recenters on the ScaledUi fair price. */
export const CENTER_ON_FAIR_LABEL = "Center range on the fair price";

/** BTC same-asset pools: same control, wording that does not say "fair price". */
export const CENTER_ON_CURRENT_PRICE_LABEL = "Center range on the current pool price";

/** SOL/hSOL: same control, wording that matches the official stake-rate center. */
export const CENTER_ON_STAKE_RATE_LABEL = "Center range on the official stake rate";

/** Calculator footnote clause for a same-stock pair. */
export const STOCK_PRICE_MOVE_NOTE = "The stock's own price moves both sides alike and is left out.";

/** Calculator footnote clause for a BTC same-asset or LST pair. */
export const SAME_ASSET_PRICE_MOVE_NOTE = "Both tokens track the same asset, and that move is left out.";

type MintPair = { mintA?: string | null; mintB?: string | null };

function hasMints(pool: MintPair): pool is { mintA: string; mintB: string } {
  return Boolean(pool.mintA && pool.mintB);
}

/**
 * Wording for BTC wraps and SOL LSTs (SOL/hSOL, SOL/JupSOL) is neutral; everything else (same-stock, stables, unknown mints)
 * keeps the existing stock phrasing. Derived from the curated-crypto mint predicates, not a new flag.
 */
export function isNeutralAssetCopyPool(pool: MintPair): boolean {
  return hasMints(pool) && isCuratedCryptoPool({ mintA: pool.mintA, mintB: pool.mintB });
}

export function centerRangeLabel(pool: MintPair): string {
  // Only SOL/hSOL has an official stake-rate reader; other curated LSTs (SOL/JupSOL) center on the pool price.
  if (hasMints(pool) && isSolHsolMintPair(pool.mintA, pool.mintB)) return CENTER_ON_STAKE_RATE_LABEL;
  if (hasMints(pool) && (isLstPool(pool) || isBtcPool(pool))) return CENTER_ON_CURRENT_PRICE_LABEL;
  return CENTER_ON_FAIR_LABEL;
}

export function shareCalcPriceMoveNote(pool: MintPair): string {
  return isNeutralAssetCopyPool(pool) ? SAME_ASSET_PRICE_MOVE_NOTE : STOCK_PRICE_MOVE_NOTE;
}
