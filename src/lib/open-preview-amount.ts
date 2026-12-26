import { USDC_MINT, USDT_MINT } from "@sofinance/engine/ids";

/** Non-binding default so an empty deposit field still shows a live range/fee preview. */
export const DEFAULT_OPEN_PREVIEW_AMOUNT = "100";

/** Small first-deposit sizes for USD stables; other tokens use the same unit amounts. */
export const OPEN_AMOUNT_QUICK_PICKS = ["10", "50", "100"] as const;

export function isUsdStableMint(mint: string | null | undefined): boolean {
  return mint === USDC_MINT || mint === USDT_MINT;
}

export function quickPickLabel(amount: string, usd: boolean): string {
  return usd ? `$${amount}` : amount;
}

/** Prefer USDC when the pool accepts it; otherwise the first listed input. */
export function preferredOpenInputId(tokens: readonly { id: string }[]): string {
  return tokens.find((token) => token.id === USDC_MINT)?.id ?? tokens[0]?.id ?? "";
}
