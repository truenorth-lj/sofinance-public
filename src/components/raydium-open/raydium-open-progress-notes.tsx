"use client";

import { RefreshCw } from "lucide-react";
import { SOL_SWAP_RECEIPT_TTL_MS } from "@/components/transactions/open/sol-swap-receipt-store";
import { solSwapReceiptLabel } from "@/components/transactions/open/use-open-submission";
import { solscanTxUrl } from "@/lib/format/explorer";
import { formatUtcTime } from "@/lib/format/datetime";
import type { RaydiumOpenState } from "./use-raydium-open";

/**
 * Notes while a position is being opened: quote loading, the SOL two-step note, a landed SOL swap waiting for step 2,
 * quote and submit errors with Try again, the keep-open note, and Refresh quote.
 */
export function RaydiumOpenProgressNotes({ state }: { state: RaydiumOpenState }) {
  const { all, copy, controller: c, quote } = state;
  return <>
    {c.quoteLoading && (
      <div role="status" className="mt-2 flex items-center gap-2 text-xs leading-5 text-smoke">
        <RefreshCw size={24} strokeWidth={2} className="preview-icon h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
        <span>{copy.fetching}</span>
      </div>
    )}

    {c.solTwoStep && !c.pendingSwap && c.submitStage !== "confirmed" && (
      <p className="mt-3 text-xs leading-5 text-smoke">{copy.solTwoStep}</p>
    )}
    {c.pendingSwap && !c.busy && c.submitStage !== "confirmed" && (
      <div role="status" data-testid="pending-sol-swap" className="mt-3 space-y-2 rounded-2xl border border-white/12 p-3 text-xs leading-5 text-cream/90">
        <p>{copy.pendingSwap(solSwapReceiptLabel(c.pendingSwap))}</p>
        <p className="text-smoke">{copy.pendingSwapNote(formatUtcTime(c.pendingSwap.landedAt + SOL_SWAP_RECEIPT_TTL_MS))}</p>
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={() => void c.signAndSend()} disabled={c.actionDisabled}
            className="rounded-full bg-lemon px-3 py-1.5 font-semibold text-ink disabled:cursor-not-allowed disabled:opacity-40">
            {copy.continue2}
          </button>
          <button type="button" onClick={c.dismissPendingSwap} className="text-cream/80 underline">
            {copy.dismiss}
          </button>
          <a className="underline" href={solscanTxUrl(c.pendingSwap.signature)} target="_blank" rel="noreferrer">{copy.viewSwap}</a>
        </div>
      </div>
    )}

    {(c.quoteError || c.error || c.reprepare) && (
      <div className="mt-3 space-y-2 text-xs leading-5 text-smoke">
        {c.quoteError && <p role="alert" className="text-coral">{all.reason(c.quoteError)}</p>}
        {c.error && <p role="alert" className="text-coral">{all.reason(c.error)}</p>}
        {c.reprepare && (
          <button type="button" onClick={() => void c.signAndSend()} disabled={c.actionDisabled} data-testid="open-reprepare"
            className="rounded-full bg-lemon px-3 py-1.5 text-xs font-semibold text-ink disabled:cursor-not-allowed disabled:opacity-40">
            {c.actionDisabled && !c.busy ? copy.freshQuote : copy.tryAgain}
          </button>
        )}
      </div>
    )}
    {c.closeLocked && <p className="mt-3 text-[11px] leading-5 text-smoke" role="status">{copy.keepOpen}</p>}

    {c.canRefreshQuote && (c.quoteError || (quote && !c.fresh)) && (
      <button type="button" onClick={c.refreshQuote} disabled={c.quoteLoading}
        className="mt-2 rounded-full border border-white/20 px-3 py-2 text-xs text-cream/80 disabled:opacity-40">
        {copy.refresh}
      </button>
    )}
  </>;
}
