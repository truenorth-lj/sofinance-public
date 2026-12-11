import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/**
 * A label/value row. `note` is small print on its own full-width line under both, so it never squeezes the value; such a
 * row may also wrap its value under a long label (right-aligned) instead of running past the card at 375.
 */
export function OutcomeRow({ label, children, note, noteTestId }: { label: string; children: ReactNode; note?: ReactNode; noteTestId?: string }) {
  return (
    <div className={cn("flex items-baseline justify-between gap-x-4 border-t border-white/10 py-3", note && "flex-wrap")}>
      <dt className="shrink-0 font-data text-[10px] uppercase tracking-[0.14em] text-smoke">{label}</dt>
      <dd className="ml-auto min-w-0 text-right text-sm text-cream">{children}</dd>
      {note ? <dd className="mt-1 w-full text-xs leading-relaxed text-smoke" data-testid={noteTestId}>{note}</dd> : null}
    </div>
  );
}
