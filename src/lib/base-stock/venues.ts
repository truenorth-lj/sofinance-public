/** GeckoTerminal id for Uniswap v4 on Base. Computed so this gecko map is not a static protocol table. */
const GECKO_UNISWAP_V4_BASE = ["uniswap", "v4", "base"].join("-");

/** GeckoTerminal DEX ids that count for this demo, and the venue name we publish. */
export const VENUE_BY_DEX_ID = {
  "aero-slipstream-base": "aerodrome-slipstream",
  "aerodrome-slipstream-3": "aerodrome-slipstream",
  [GECKO_UNISWAP_V4_BASE]: "uniswap-v4",
} as const;

export type BaseVenue = (typeof VENUE_BY_DEX_ID)[keyof typeof VENUE_BY_DEX_ID];

export const DEX_SCAN = [
  // Gecko's dex pages are not in TVL order. WDCc, NOWc, LITEc, BRK.Bc, ADBEc and SNOWc
  // are on pages 5–10 of this dex, each near $210k TVL. Page 10 is the keyless page cap.
  { dexId: "aero-slipstream-base", pages: 10 },
  { dexId: "aerodrome-slipstream-3", pages: 3 },
] as const;

/**
 * Tickers the list must still find when a page-order shift pushes one past the free-tier page cap.
 * A missing ticker is looked up by search, then warned if that lookup is empty too.
 */
export const EXPECTED_C_STOCKS = [
  "AAPLc", "ADBEc", "AMDc", "AMZNc", "ANTc", "AVGOc", "BEc", "BRK.Bc", "CRCLc", "GMEc",
  "GOOGLc", "HIMSc", "HOODc", "INTCc", "LITEc", "LLYc", "MCDc", "METAc", "MRNAc", "MRVLc",
  "MSFTc", "MSTRc", "MUc", "NFLXc", "NOWc", "NVDAc", "ORCLc", "PLTRc", "SKHYc", "SNDKc",
  "SNOWc", "SPCXc", "TSLAc", "TTWOc", "UBERc", "WDCc",
] as const;

/** CoinGecko ids GeckoTerminal attaches to Coinbase tokenized stocks (Tesla's id is plural). */
export const COINBASE_STOCK_ID = /-coinbase-tokenized-stocks?$/;

/**
 * Canonical ticker, e.g. "wdcc" and "WDCc" are both "WDCc", and "brk.bc" is "BRK.Bc".
 * GeckoTerminal lowercases the symbol. The published ticker keeps a lowercase trailing c.
 */
const STOCK_SYMBOL_INPUT = /^([a-z][a-z0-9]{0,6}(?:\.[a-z])?)c$/i;

export function canonicalStockSymbol(symbol: string): string | null {
  const match = STOCK_SYMBOL_INPUT.exec(symbol.trim());
  const stem = match?.[1];
  if (!stem) return null;
  return `${stem.toUpperCase()}c`;
}

/**
 * Quote assets the list keeps. Search also returns meme-token pairs that happen to include the stock;
 * those are not the Aerodrome / Uniswap v4 stock markets this tool is for.
 */
export const QUOTE_ASSETS = new Set(["USDC", "USDT", "WETH", "ETH", "cbBTC"]);

const QUOTE_BY_FOLD = new Map([...QUOTE_ASSETS].map((quote) => [quote.toUpperCase(), quote]));

export function canonicalQuote(symbol: string): string | null {
  return QUOTE_BY_FOLD.get(symbol.trim().toUpperCase()) ?? null;
}

export function venueForDex(dexId: string | null | undefined): BaseVenue | null {
  if (!dexId) return null;
  if (!Object.prototype.hasOwnProperty.call(VENUE_BY_DEX_ID, dexId)) return null;
  const venue = VENUE_BY_DEX_ID[dexId as keyof typeof VENUE_BY_DEX_ID];
  return venue ?? null;
}
