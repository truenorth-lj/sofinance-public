import { SiteLogo } from "@/components/site-logo";
import { FEE_NOTE, SELF_CUSTODY } from "@/lib/base-stock/copy";

export function BaseDemoHeader() {
  return (
    <header className="flex flex-col gap-4">
      <SiteLogo />
      <div>
        <p className="font-mono text-xs uppercase tracking-[0.16em] text-cream/60">Base mainnet and Base Sepolia</p>
        <h1 className="mt-2 font-display text-3xl font-bold text-cream">Base stock pools</h1>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-cream/80">{SELF_CUSTODY}</p>
        <p className="mt-2 text-sm text-cream/70" data-testid="fees-note">{FEE_NOTE}</p>
      </div>
    </header>
  );
}
