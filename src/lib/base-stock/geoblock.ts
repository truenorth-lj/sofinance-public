/** US visitors do not reach the stock-token liquidity transaction step. */
export const US_STOCK_LP_MESSAGE =
  "Stock-token liquidity transactions are not available from the United States.";

/** True only for a known US country code. Unknown (no header) is not a block. */
export function stockLpBlocked(country: string | null | undefined): boolean {
  return country?.trim().toUpperCase() === "US";
}

export function assertStockLpAllowed(country: string | null | undefined): void {
  if (stockLpBlocked(country)) throw new Error(US_STOCK_LP_MESSAGE);
}
