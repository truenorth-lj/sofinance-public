import { USDC_MINT, USDT_MINT } from "@sofinance/engine/ids";
import type { OpenPositionQuote } from "@sofinance/engine/open-types";
import type { TokenMetadata } from "@sofinance/engine/token-metadata";
import type { WalletAsset } from "@sofinance/engine/wallet-types";
import { withCuratedTokenNames } from "@/lib/curated-token-names";
import { shortAddress } from "@/lib/format/address";
import { balanceSymbol, tokenSymbol } from "@/lib/position-label";
import type { TickRange } from "@/lib/range-apr/selection";
import { isSolInputBlocked } from "@/lib/sol-input-policy";
import { isNativeSolDisabledForPool } from "@/lib/sol-pool-native-input";
import { assetMetadata } from "../token-picker";
import type { OpenPositionPair } from "../use-open-position-controller";

/** Pure view model for the Raydium Create-position modal: no React, no I/O. */

/** Known symbols so the shared picker can label SOL, USDC, USDT, and the pool tokens before Jupiter metadata arrives. */
export function openPickerMetadata(
  pair: OpenPositionPair,
  assets: readonly WalletAsset[],
  remote: Record<string, TokenMetadata>,
): Record<string, TokenMetadata> {
  const next: Record<string, TokenMetadata> = { ...remote };
  for (const asset of assets) {
    if (assetMetadata(asset, next)) continue;
    const poolSymbol = asset.mint === pair.mintA ? pair.symbolA : asset.mint === pair.mintB ? pair.symbolB : null;
    const symbol = poolSymbol ?? tokenSymbol(asset.mint);
    if (!poolSymbol && symbol === shortAddress(asset.mint)) continue;
    next[asset.mint] = {
      mint: asset.mint,
      symbol,
      name: asset.kind === "native" ? "Solana" : asset.mint === USDT_MINT ? "Tether USD" : asset.mint === USDC_MINT ? "USD Coin" : symbol,
      icon: null,
      isVerified: false,
      decimals: asset.decimals,
      tokenProgram: asset.tokenProgram,
    };
  }
  // Same-symbol tokens (Wormhole WBTC vs BitGo WBTC) are told apart by mint: the curated name wins over any indexed name.
  return withCuratedTokenNames(next);
}

/**
 * Quote warnings shown under the cost details: one-time rent notes only. The quote's generic Token-2022 and
 * freeze-authority notes (true for every xStock pool) are not shown; a pool asset that is actually paused, frozen
 * or charges a transfer fee still fails the quote with its blocking error.
 */
function isDetailWarning(warning: string) {
  return warning.startsWith("This tick range has no protocol position yet") ||
    warning.startsWith("This range initializes tick array(s)");
}

/** What the quote box shows: round-trip cost %, the input symbol, rent notes, and the upfront SOL cost. */
type QuoteCostSummary = {
  totalCostPercent: string | null;
  inputSymbol: string;
  detailWarnings: string[];
  upfrontCost: bigint;
};

export function quoteCostSummary(quote: OpenPositionQuote | null, pair: OpenPositionPair): QuoteCostSummary {
  const totalCostPercent = quote && BigInt(quote.requested) > 0n
    ? (Number(quote.roundtripCostInput) / Number(quote.requested) * 100).toFixed(2)
    : null;
  const inputSymbol = quote
    ? balanceSymbol(
        quote.inputMint,
        quote.inputKind,
        tokenSymbol(quote.inputMint, undefined, quote.inputMint === pair.mintA ? pair.symbolA : quote.inputMint === pair.mintB ? pair.symbolB : undefined),
      )
    : "SOL";
  const detailWarnings = quote?.warnings.filter(isDetailWarning) ?? [];
  const upfrontCost = quote ? BigInt(quote.rent.refundableLamports) + BigInt(quote.rent.nonRefundableLamports)
    + BigInt(quote.rent.walletTokenAccountLamports ?? "0") + BigInt(quote.networkFeeLamportsEstimate) : 0n;
  return { totalCostPercent, inputSymbol, detailWarnings, upfrontCost };
}

/** Price the exact ticks a live quote for the current selection would sign; otherwise the preset / typed band. */
export function quotedTickRange(quote: OpenPositionQuote | null, rangePreset: string): TickRange | null {
  return quote && quote.rangePreset === rangePreset
    ? { tickLower: quote.tickLower, tickUpper: quote.tickUpper } : null;
}

const WIDTHS = ["micro", "tight", "standard", "wide"] as const;

/** The fields of a historical-average band the picker draws. */
type StrategyBand = { priceLower: number; priceUpper: number; tickLower: number; tickUpper: number };

/** The historical-average bands the picker draws, one per width, or null when that strategy is not active. */
export function strategyDisplayBands(historicalBands: Record<(typeof WIDTHS)[number], StrategyBand> | null) {
  return historicalBands
    ? Object.fromEntries(WIDTHS.map((width) => {
      const band = historicalBands[width];
      return [width, { priceLower: band.priceLower, priceUpper: band.priceUpper, tickLower: band.tickLower, tickUpper: band.tickUpper }];
    }))
    : null;
}

/** The strategy's ticks for a preset; a custom range has none. */
export function strategyTickRange(range: TickRange | null, rangePreset: string): TickRange | null {
  return range && rangePreset !== "custom"
    ? { tickLower: range.tickLower, tickUpper: range.tickUpper }
    : null;
}

/** The typed amount as a number, or null when it is blank or not a finite number. */
export function typedDepositAmount(amount: string): number | null {
  const typedAmount = Number(amount);
  return amount.trim() && Number.isFinite(typedAmount) ? typedAmount : null;
}

/** Rounded to cents so the debounced Best ranking does not churn on sub-cent changes. */
export function roundedCapitalUsd(usd: number | null): number | null {
  return usd === null ? null : Math.round(usd * 100) / 100;
}

type AssetInputNote = "sol-input-disabled" | "sol-pool-native-input" | null;

/** Why some SOL inputs are off: SOL input is disabled everywhere, or native SOL is off for this pool. */
export function assetInputNote(assets: readonly WalletAsset[], pair: OpenPositionPair): AssetInputNote {
  if (assets.some((asset) => isSolInputBlocked(asset.kind))) return "sol-input-disabled";
  if (assets.some((asset) => isNativeSolDisabledForPool(asset.kind, pair))) return "sol-pool-native-input";
  return null;
}
