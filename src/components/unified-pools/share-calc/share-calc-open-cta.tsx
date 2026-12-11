"use client";

import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { cn } from "@/lib/cn";
import type { CalcCopy } from "@/lib/calc-copy";
import type { OpenAction } from "../pool-list";

/** Full-width open button for the side panel; it follows the pool card's open action. */
export function OpenCta({ action, label, copy }: { action: OpenAction; label: string; copy: CalcCopy }) {
  const cls = "flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-lemon text-sm font-semibold text-ink outline-none transition-colors hover:bg-lemon/90 focus-visible:shadow-[0_0_0_3px_var(--color-cream)]";
  const content = <>{copy.openPosition}<ArrowUpRight className="h-4 w-4" aria-hidden="true" /></>;
  if (action.kind === "open") return <button type="button" onClick={action.onOpen} className={cls} aria-label={copy.openPositionIn(label)}>{content}</button>;
  if (action.kind === "link") return <Link href={action.href} className={cls} aria-label={copy.openPositionIn(label)}>{content}</Link>;
  return <div>
    <button type="button" disabled aria-disabled="true" aria-label={`${copy.openPositionIn(label)}: ${copy.disabledReason(action.reason)}`}
      className={cn(cls, "cursor-not-allowed bg-white/10 text-cream/40 hover:bg-white/10")}>{content}</button>
    <p className="mt-2 text-[12px] text-smoke">{copy.disabledReason(action.reason)}</p>
  </div>;
}
