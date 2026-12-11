import type { ChartUnit } from "./comparison-chart-model";

export function UnitToggle({ unit, symbol, onChange }: { unit: ChartUnit; symbol: string; onChange: (unit: ChartUnit) => void }) {
  const option = (value: ChartUnit, label: string) => (
    <button
      type="button"
      aria-pressed={unit === value}
      onClick={() => onChange(value)}
      className={`h-6 rounded-full px-2.5 font-data text-[10px] uppercase tracking-[0.14em] outline-none transition-colors focus-visible:shadow-[0_0_0_2px_#0d0d0c] ${
        unit === value ? "bg-ink text-cream" : "text-ink/70 hover:text-ink"
      }`}
    >
      {label}
    </button>
  );
  return (
    <div role="group" aria-label="Chart unit" className="inline-flex items-center rounded-full border border-ink/70 p-0.5">
      {option("shares", `${symbol} shares`)}
      {option("usdc", "USDC")}
    </div>
  );
}
