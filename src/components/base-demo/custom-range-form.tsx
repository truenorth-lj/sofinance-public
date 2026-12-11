export function CustomRangeForm({
  customMin,
  customMax,
  onCustomMin,
  onCustomMax,
  onCheckRange,
}: {
  customMin: string;
  customMax: string;
  onCustomMin: (value: string) => void;
  onCustomMax: (value: string) => void;
  onCheckRange: () => void;
}) {
  return (
    <form
      className="mt-5 flex flex-wrap items-end gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        onCheckRange();
      }}
    >
      <label className="flex flex-col gap-1 text-xs text-cream/70">
        Min
        <input className="rounded-xl border border-white/15 bg-canvas px-3 py-2 text-sm text-cream" inputMode="decimal" value={customMin} onChange={(event) => onCustomMin(event.target.value)} data-testid="custom-min" />
      </label>
      <label className="flex flex-col gap-1 text-xs text-cream/70">
        Max
        <input className="rounded-xl border border-white/15 bg-canvas px-3 py-2 text-sm text-cream" inputMode="decimal" value={customMax} onChange={(event) => onCustomMax(event.target.value)} data-testid="custom-max" />
      </label>
      <button type="submit" className="rounded-full border border-white/20 px-4 py-2 text-sm text-cream">Check this range</button>
    </form>
  );
}
