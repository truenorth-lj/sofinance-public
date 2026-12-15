"use client";

import { useState } from "react";
import { Coins } from "lucide-react";
import { useLocale } from "@/i18n/locale-context";
import { reclaimCopy } from "@/lib/reclaim-rent/copy";
import { useWalletConnection } from "../wallet-connection";
import { ReclaimRentDialog } from "./reclaim-rent-dialog";

/** Portfolio's "Reclaim rent" button and its popup. Always visible; a disconnected wallet gets the connect prompt inside the popup. */
export function ReclaimRentButton({ disabled, onReclaimed }: { disabled: boolean; onReclaimed: () => void }) {
  const { address, connected, restoring, connect, signTransaction } = useWalletConnection();
  const [open, setOpen] = useState(false);
  // Each opening mounts a fresh dialog, so a previous run's result never shows on the next one.
  const [openings, setOpenings] = useState(0);
  const copy = reclaimCopy(useLocale());
  return <>
    <button type="button" disabled={disabled} onClick={() => { setOpenings((count) => count + 1); setOpen(true); }} data-testid="reclaim-rent-button"
      className="inline-flex items-center gap-1.5 rounded-full border border-white/20 px-3 py-1.5 text-xs font-semibold text-cream/80 transition-colors hover:border-white/40 disabled:opacity-40">
      <Coins aria-hidden="true" className="h-3.5 w-3.5" />{copy.button}
    </button>
    {openings > 0 && <ReclaimRentDialog key={openings} open={open} onClose={() => setOpen(false)} wallet={address || null} connected={connected} restoring={Boolean(restoring)} onConnect={connect}
      signTransaction={signTransaction} onReclaimed={onReclaimed} />}
  </>;
}
