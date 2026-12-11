import type { ExitAsset } from "@/lib/lp-intent";

export const DAY_MS = 86_400_000;
export const DAY_STOPS = [1, 2, 3, 5, 7, 10, 14, 21, 30, 45, 60, 90, 120, 150, 180, 240, 300, 365] as const;
export const AMOUNT_STOPS = [
  50, 100, 200, 300, 500, 750, 1000, 1500, 2000, 3000, 5000, 7500, 10000, 15000, 20000, 30000, 50000, 75000, 100000,
] as const;
export const LOSS_PCT_STOPS = [0.5, 1, 2, 3, 4, 5, 7.5, 10, 15, 20, 25, 30, 40, 50, 75, 100] as const;

export const EXITS: Record<ExitAsset, { label: string; title: string; detail: string }> = {
  usdc: {
    label: "USDC",
    title: "Back to USDC",
    detail: "Swap both tokens back. Today's exit preview returns USDC plus a small SOL rent refund.",
  },
  tokens: {
    label: "the original tokens",
    title: "Keep the tokens",
    detail: "Skip the swap. You stay exposed to the tokens' price after leaving the pool.",
  },
};
