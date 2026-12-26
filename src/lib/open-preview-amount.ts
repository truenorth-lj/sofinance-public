import { USDC_MINT, USDT_MINT } from "@sofinance/engine/ids";
import { BASE_DEPOSIT_EXTRA_INPUTS } from "@/lib/base-clmm/deposit-inputs";

const BASE_USDC = BASE_DEPOSIT_EXTRA_INPUTS.find((token) => token.symbol === "USDC")!.id;
const BASE_USDT = BASE_DEPOSIT_EXTRA_INPUTS.find((token) => token.symbol === "USDT")!.id;

/** Non-binding default so an empty USD-stable deposit field still shows a live range/fee preview. */
export const DEFAULT_OPEN_PREVIEW_AMOUNT = "100";

/** Small first-deposit sizes for USD stables only. */
export const OPEN_AMOUNT_QUICK_PICKS = ["10", "50", "100"] as const;

const USD_STABLE_MINTS = new Set([
  USDC_MINT,
  USDT_MINT,
  BASE_USDC.toLowerCase(),
  BASE_USDT.toLowerCase(),
]);

function mintKey(mint: string): string {
  return mint.startsWith("0x") ? mint.toLowerCase() : mint;
}

export function isUsdStableMint(mint: string | null | undefined): boolean {
  return Boolean(mint && USD_STABLE_MINTS.has(mintKey(mint)));
}

/** Prefill `"100"` only for USD stablecoins; every other input stays empty. */
export function defaultOpenPreviewAmount(mint: string | null | undefined): string {
  return isUsdStableMint(mint) ? DEFAULT_OPEN_PREVIEW_AMOUNT : "";
}

export function quickPickLabel(amount: string, usd: boolean): string {
  return usd ? `$${amount}` : amount;
}

/** Prefer USDC, then USDT, when the pool accepts a USD stablecoin; otherwise the first listed input. */
export function preferredOpenInputId(tokens: readonly { id: string }[]): string {
  return tokens.find((token) => mintKey(token.id) === USDC_MINT || mintKey(token.id) === BASE_USDC.toLowerCase())?.id
    ?? tokens.find((token) => isUsdStableMint(token.id))?.id
    ?? tokens[0]?.id
    ?? "";
}
