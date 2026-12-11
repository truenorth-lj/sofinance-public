"use client";

import { shortAddress } from "@/lib/format/address";
import { solscanTxUrl } from "@/lib/format/explorer";
import type { RaydiumOpenState } from "./use-raydium-open";

/** Transaction status: the sent open (with Check status), an unconfirmed SOL swap to recheck, and the opened result. */
export function RaydiumOpenTxStatus({ state }: { state: RaydiumOpenState }) {
  const { copy, controller: c, status } = state;
  return <>
    {c.signature && c.submitStage !== "confirmed" && <div className="mt-3 space-y-2 text-sm" role="status">
      <p>{status}</p>
      <a className="block text-cream/90 underline" href={solscanTxUrl(c.signature)} target="_blank" rel="noreferrer">{copy.viewOriginal}</a>
      {c.retryConfirmation && <button type="button" onClick={c.retryConfirmation} className="text-cream/90 underline">{copy.checkStatus}</button>}
    </div>}
    {c.unconfirmedSwap && (
      <div className="mt-4 rounded-xl border border-amber-300/40 p-3 text-sm text-cream" role="status">
        <p>{copy.unconfirmedSwap}</p>
        <a className="block underline" href={solscanTxUrl(c.unconfirmedSwap.signature)} target="_blank" rel="noreferrer">{copy.viewOriginalSwap}</a>
        <button type="button" className="mt-2 underline disabled:opacity-40" disabled={c.busy || c.checkingSwap || !c.connected}
          onClick={() => void c.recheckSwap()}>{c.checkingSwap ? copy.checkingSwap : copy.recheckSwap}</button>
      </div>
    )}
    {c.submitStage === "confirmed" ? (
      <div className="mt-3 space-y-2 text-sm">
        <p role="status" className="text-mint">{copy.opened}</p>
        <a className="block text-cream/90 underline" href={solscanTxUrl(c.signature)} target="_blank" rel="noreferrer">
          {copy.solscan}
        </a>
        {/* Plain link on purpose (unchanged since before the [locale] move); the lint rule now sees /[locale]/app. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a className="block text-cream/90 underline" href="/app/portfolio">
          {copy.openInPositions(c.positionMint ? ` (${shortAddress(c.positionMint)})` : "")}
        </a>
        <button type="button" onClick={c.createAnother} className="text-cream/90 underline">{copy.createAnother}</button>
      </div>
    ) : null}
  </>;
}
