"use client";

import { OPEN_AMOUNT_QUICK_PICKS, isUsdStableMint, quickPickLabel } from "@/lib/open-preview-amount";

/** Compact $10 / $50 / $100 picks beside a USD-stablecoin deposit amount field. */
export function AmountQuickPicks({
  mint, amount, disabled, onPick, ariaLabel,
}: {
  mint?: string | null;
  amount: string;
  disabled?: boolean;
  onPick: (value: string) => void;
  ariaLabel: string;
}) {
  if (!isUsdStableMint(mint)) return null;
  return (
    <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label={ariaLabel} data-testid="amount-quick-picks">
      {OPEN_AMOUNT_QUICK_PICKS.map((value) => {
        const active = amount.trim() === value;
        return (
          <button
            key={value}
            type="button"
            disabled={disabled}
            aria-pressed={active}
            onClick={() => onPick(value)}
            className={`rounded-md px-2 py-0.5 text-[12px] font-medium outline-none focus-visible:shadow-[0_0_0_2px_var(--color-lilac)] disabled:cursor-not-allowed disabled:opacity-40 ${
              active ? "bg-white/20 text-cream" : "bg-white/[0.08] text-cream/80 hover:bg-white/15"
            }`}
          >
            {quickPickLabel(value, true)}
          </button>
        );
      })}
    </div>
  );
}
