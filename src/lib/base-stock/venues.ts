/** GeckoTerminal DEX ids that count for this demo, and the venue name we publish. */
export const VENUE_BY_DEX_ID = {
  "aero-slipstream-base": "aerodrome-slipstream",
  "aerodrome-slipstream-3": "aerodrome-slipstream",
  "uniswap-v4-base": "uniswap-v4",
} as const;

export type BaseVenue = (typeof VENUE_BY_DEX_ID)[keyof typeof VENUE_BY_DEX_ID];

export const DEX_SCAN = [
  { dexId: "aero-slipstream-base", pages: 4 },
  { dexId: "aerodrome-slipstream-3", pages: 3 },
] as const;

/** CoinGecko ids GeckoTerminal attaches to Coinbase tokenized stocks (Tesla's id is plural). */
export const COINBASE_STOCK_ID = /-coinbase-tokenized-stocks?$/;

export const STOCK_SYMBOL = /^[A-Z][A-Z0-9]{0,7}c$/;

/**
 * Quote assets the list keeps. Search also returns meme-token pairs that happen to include the stock;
 * those are not the Aerodrome / Uniswap v4 stock markets this tool is for.
 */
export const QUOTE_ASSETS = new Set(["USDC", "USDT", "WETH", "ETH", "cbBTC"]);

export function venueForDex(dexId: string | null | undefined): BaseVenue | null {
  if (!dexId) return null;
  return Object.prototype.hasOwnProperty.call(VENUE_BY_DEX_ID, dexId)
    ? VENUE_BY_DEX_ID[dexId as keyof typeof VENUE_BY_DEX_ID]
    : null;
}
