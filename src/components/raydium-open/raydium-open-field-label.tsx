"use client";

import { useId, useState } from "react";
import { Info } from "lucide-react";
import { useLocale } from "@/i18n/locale-context";
import { OPEN_COPY } from "@/lib/open-copy";

type FieldName = "Token A" | "Token B" | "Aligned range" | "Status" | "Quote validity" | "Total cost" | "Refundable rent (NFT)"
  | "Wallet token account rent" | "Non-refundable rent" | "Network fee (est.)" | "Wallet SOL" | "Protocol fee";

/** A quote-box label with an info button that shows the field's help on hover. */
export function FieldLabel({ label, help }: { label: FieldName; help?: string }) {
  const copy = OPEN_COPY[useLocale()].raydium;
  const id = useId();
  const [open, setOpen] = useState(false);
  return (
    <dt className="relative flex items-center gap-1.5 text-smoke">
      {copy.field(label)}
      <button type="button" aria-label={OPEN_COPY[useLocale()].picker.about(copy.field(label))} aria-describedby={open ? id : undefined}
        onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}
        onKeyDown={(event) => { if (event.key === "Escape") setOpen(false); }}
        className="inline-flex shrink-0 rounded text-smoke hover:text-cream/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cream/70">
        <Info size={24} strokeWidth={2} className="preview-icon h-3.5 w-3.5" aria-hidden="true" />
      </button>
      {open && <span id={id} role="tooltip" className="pointer-events-none absolute left-0 top-full z-20 mt-1 w-64 max-w-[75vw] rounded-lg border border-white/20 bg-char px-3 py-2 text-left text-xs font-normal leading-5 text-cream/90 shadow-xl">
        {help ?? copy.help(label)}
      </span>}
    </dt>
  );
}
