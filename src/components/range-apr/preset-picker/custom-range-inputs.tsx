import type { PickerCopy } from "./range-preset-picker-model";

/** The Custom min / max price fields. */
export function CustomRangeInputs({ minPrice, maxPrice, onMinPrice, onMaxPrice, copy }: {
  minPrice: string;
  maxPrice: string;
  onMinPrice: (value: string) => void;
  onMaxPrice: (value: string) => void;
  copy: PickerCopy;
}) {
  return (
    <div className="mt-2 grid grid-cols-2 gap-2">
      <input
        aria-label={copy.minPrice}
        className="rounded-2xl border border-white/20 bg-white/[0.06] px-3 py-2 text-base sm:text-sm text-cream"
        value={minPrice}
        onChange={(event) => onMinPrice(event.target.value)}
        placeholder={copy.min}
      />
      <input
        aria-label={copy.maxPrice}
        className="rounded-2xl border border-white/20 bg-white/[0.06] px-3 py-2 text-base sm:text-sm text-cream"
        value={maxPrice}
        onChange={(event) => onMaxPrice(event.target.value)}
        placeholder={copy.max}
      />
    </div>
  );
}
