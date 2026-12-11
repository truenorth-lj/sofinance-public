import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/cn";

/** Filter-bar pills (11/4 redesign): a rounded dropdown; lemon border once it narrows the list. */
export const pillBase = "h-10 rounded-full border bg-white/[0.06] text-base font-semibold sm:text-[13px] text-cream outline-none transition-colors focus-visible:border-white/60";
export const pillIdle = "border-white/12 hover:border-white/30";
export const pillOn = "border-lemon/70";

export function PillSelect<T extends string>({ label, value, onChange, options, active = false, icon, testId }: {
  label: string; value: T; onChange: (value: T) => void; options: { value: T; label: string }[];
  active?: boolean; icon?: ReactNode; testId?: string;
}) {
  return <label className="relative inline-flex">
    <span className="sr-only">{label}</span>
    {icon && <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-cream/70" aria-hidden="true">{icon}</span>}
    <select value={value} data-testid={testId} onChange={(event) => onChange(event.target.value as T)}
      className={cn(pillBase, "appearance-none pr-10 [field-sizing:content]", icon ? "pl-10" : "pl-5", active ? pillOn : pillIdle)}>
      {options.map((option) => <option key={option.value} value={option.value} className="bg-char">{option.label}</option>)}
    </select>
    <ChevronDown className="pointer-events-none absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 text-cream/70" aria-hidden="true" />
  </label>;
}
