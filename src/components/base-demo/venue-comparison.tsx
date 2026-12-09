import { FEE_NOTE } from "@/lib/base-stock/copy";
import { HOOK_SESSION_FEES, STOCK_HOURS_HOOK } from "@/lib/base-stock/stock-hours-hook";
import type { ListedPool } from "@/lib/base-stock/types";
import { bestPool, money, shortId, VENUES } from "./base-demo-model";

export function VenueComparison({
  pools,
  selectedToken,
  selectedPoolId,
  onPool,
  mode = "listed",
  onMode = () => {},
}: {
  pools: ListedPool[];
  selectedToken: string;
  selectedPoolId: string;
  onPool: (poolId: string) => void;
  mode?: "listed" | "hook";
  onMode?: (mode: "listed" | "hook") => void;
}) {
  return (
    <section className="grid gap-4 md:grid-cols-2" aria-label="Venue comparison">
      {VENUES.map((venue) => {
        const pool = bestPool(pools, selectedToken, venue.id);
        const selected = mode === "listed" && pool?.poolId === selectedPoolId;
        return (
          <article
            key={venue.id}
            data-testid={`venue-${venue.id}`}
            className={`rounded-[24px] border p-5 ${selected ? "border-cream/70 bg-char" : "border-white/12 bg-char/60"}`}
          >
            <h2 className="font-display text-lg font-bold text-cream">{venue.label}</h2>
            {pool ? (
              <div className="mt-4 flex flex-col gap-2 text-sm text-cream/80">
                <p>{pool.token} / {pool.quote}</p>
                <p>Fee tier {pool.feeTier ?? "unavailable"}</p>
                <p>TVL {money(pool.tvlUsd)}</p>
                <p>24h volume {money(pool.volume24hUsd)}</p>
                <p className="break-all font-mono text-xs text-cream/60" title={pool.poolId}>{shortId(pool.poolId)}</p>
                <p data-testid={`${venue.id}-note`}>{pool.note}</p>
                <button
                  type="button"
                  className="mt-2 w-fit rounded-full border border-white/20 px-4 py-2 text-cream"
                  onClick={() => { onMode("listed"); onPool(pool.poolId); }}
                  aria-pressed={selected}
                >
                  {selected ? "Showing this pool" : "Use this pool"}
                </button>
              </div>
            ) : (
              <p className="mt-4 text-sm text-cream/70">No verified pool for this stock on this venue.</p>
            )}
          </article>
        );
      })}
      <article
        data-testid="venue-stock-hours-hook"
        className={`rounded-[24px] border p-5 md:col-span-2 ${mode === "hook" ? "border-cream/70 bg-char" : "border-white/12 bg-char/60"}`}
      >
        <h2 className="font-display text-lg font-bold text-cream">Uniswap v4 + Stock Hours Hook</h2>
        <div className="mt-4 flex flex-col gap-2 text-sm text-cream/80">
          <p>Base Sepolia test pool. {STOCK_HOURS_HOOK.symbol0} / {STOCK_HOURS_HOOK.symbol1}. The transaction uses the current on-chain price.</p>
          <ul data-testid="hook-fees" className="list-disc pl-5">
            {HOOK_SESSION_FEES.map((fee) => <li key={fee.regime}>{fee.label}</li>)}
          </ul>
          <p className="break-all font-mono text-xs text-cream/60">{STOCK_HOURS_HOOK.hooks}</p>
          <p>{FEE_NOTE}</p>
          <button
            type="button"
            className="mt-2 w-fit rounded-full border border-white/20 px-4 py-2 text-cream"
            onClick={() => onMode("hook")}
            aria-pressed={mode === "hook"}
          >
            {mode === "hook" ? "Showing this pool" : "Use this pool"}
          </button>
        </div>
      </article>
    </section>
  );
}
