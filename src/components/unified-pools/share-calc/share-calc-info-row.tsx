import type { ReactNode } from "react";

/** A label / value row of the side panel. */
export function InfoRow({ label, children }: { label: string; children: ReactNode }) {
  return <div className="flex items-baseline justify-between gap-4 py-1.5">
    <dt className="text-[13px] text-smoke">{label}</dt>
    <dd className="text-right text-[13px] tabular-nums text-cream">{children}</dd>
  </div>;
}
