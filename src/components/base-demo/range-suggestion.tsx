import type { RangeSuggestion } from "@/lib/base-stock/types";
import { price } from "./base-demo-model";

/** The suggested range's prices, presets, custom check and the US-session notes. */
export function RangeSuggestionDetails({ range }: { range: RangeSuggestion }) {
  return (
    <div className="mt-4 flex flex-col gap-4">
      <p className="text-sm text-cream/70">{range.priceUnit}</p>
      {range.center !== null || range.currentPrice !== null ? (
        <p className="text-sm text-cream/80" data-testid="range-prices">
          {range.center !== null ? `Centre ${price.format(range.center)} (average of included US-session closes). ` : ""}
          {range.currentPrice !== null ? `Current price ${price.format(range.currentPrice)}.` : ""}
        </p>
      ) : null}
      {range.stale || range.degraded ? (
        <p className="text-sm text-cream" role="status" data-testid="range-stale">
          {range.reason ?? range.degraded}
          {range.as_of ? ` Data as of ${range.as_of}.` : ""}
        </p>
      ) : range.reason ? <p className="text-sm text-cream/80">{range.reason}</p> : null}
      <div className="grid gap-3 md:grid-cols-3">
        {range.presets.map((preset) => (
          <div key={preset.id} data-testid={`range-${preset.id}`} className="rounded-2xl border border-white/10 p-4">
            <p className="font-display font-bold text-cream">{preset.name}</p>
            <p className="mt-2 text-sm text-cream/80">{price.format(preset.priceLower)} – {price.format(preset.priceUpper)}</p>
            <p className="mt-2 text-sm text-cream">{preset.label}</p>
          </div>
        ))}
      </div>
      {range.custom ? (
        <p className="text-sm text-cream" data-testid="custom-range">
          Custom {price.format(range.custom.priceMin)} – {price.format(range.custom.priceMax)}. {range.custom.label}
        </p>
      ) : null}
      <div className="text-sm leading-6 text-cream/70" data-testid="session-flags">
        <p>{range.session.includedHours} US-session hours included. {range.session.offHours} off-hours excluded. {range.session.staleNavHours} stale NAV hours excluded.</p>
        <p>{range.session.offHoursNote}</p>
        <p>{range.session.staleNavNote}</p>
      </div>
      <p className="text-sm text-cream/70">{range.note}</p>
    </div>
  );
}
