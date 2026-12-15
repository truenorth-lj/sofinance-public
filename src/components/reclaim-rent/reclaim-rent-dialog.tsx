"use client";

import { LoaderCircle } from "lucide-react";
import type { VersionedTransaction } from "@solana/web3.js";
import { useLocale } from "@/i18n/locale-context";
import { shortAddress } from "@/lib/format/address";
import { isSweep, type ReclaimItem } from "@/lib/reclaim-rent/model";
import { fillCopy, reclaimCopy, type ReclaimCopy } from "@/lib/reclaim-rent/copy";
import type { ReclaimProblem } from "@/lib/reclaim-rent/run-client";
import { reclaimMaxNetworkFeeSol } from "@/lib/reclaim-rent/network-fee";
import { formatRawAmount, lamportsToSol, selectionTotals, selectedItems } from "@/lib/reclaim-rent/selection";
import { dexDescriptors } from "@/lib/dex/client";
import { ActionDialog } from "../portfolio/action-dialog";
import { useTokenMetadata } from "../use-token-metadata";
import { useReclaimRent } from "./use-reclaim-rent";

const primary = "inline-flex items-center justify-center gap-2 rounded-full bg-lemon px-5 py-3 text-sm font-semibold text-ink transition-colors enabled:hover:bg-[#fff27f] disabled:cursor-not-allowed disabled:opacity-40";
const secondary = "inline-flex items-center justify-center gap-2 rounded-full border border-white/25 px-5 py-3 text-sm font-semibold text-cream transition-colors enabled:hover:border-white/50 disabled:cursor-not-allowed disabled:opacity-40";

const PROBLEM_COPY: Record<ReclaimProblem, keyof ReclaimCopy> = { rejected: "rejected", expired: "expired", "manual-review": "manualReview", failed: "failed", stale: "stale" };

/**
 * Portfolio's "Reclaim rent" popup: lists the accounts the scan found (mint, balance, rent), lets the user untick any,
 * then prepares, approves and confirms the batches. SoFinance takes no fee and nothing is signed before Reclaim is pressed.
 */
export function ReclaimRentDialog({ open, onClose, wallet, connected, restoring, onConnect, signTransaction, onReclaimed }: {
  open: boolean; onClose: () => void; wallet: string | null; connected: boolean; restoring: boolean; onConnect: () => void;
  signTransaction: (transaction: VersionedTransaction) => Promise<VersionedTransaction>; onReclaimed: () => void;
}) {
  const copy = reclaimCopy(useLocale());
  const state = useReclaimRent({ wallet: connected ? wallet : null, signTransaction, open, onReclaimed });
  const { scan, selected, progress, result } = state;
  const items = scan?.items ?? [];
  const metadata = useTokenMetadata(items.flatMap((item) => item.kind === "close-position" ? [] : [item.mint]));
  const symbolOf = (mint: string) => metadata[mint]?.symbol || shortAddress(mint);
  const totals = selectionTotals(items, selected);
  const busy = state.running;
  const keptCount = scan?.kept.length ?? 0;
  const hasUnticked = items.some((item) => !item.defaultSelected);
  const progressText = !progress ? null : progress.stage === "preparing" ? copy.preparing
    : fillCopy(progress.stage === "signing" ? copy.signing : copy.confirming, { index: progress.index, total: progress.total });
  const resultText = !result ? null : fillCopy(result.failedIds.length ? copy.partial : copy.done, { sol: lamportsToSol(result.reclaimedLamports), count: result.closedIds.length, failed: result.failedIds.length });
  const resultProblem = result?.problem ? copy[PROBLEM_COPY[result.problem]] : null;
  const dexName = (dex: string) => dexDescriptors.descriptorFor(dex)?.displayName ?? dex;
  const row = (item: ReclaimItem) => {
    const label = item.kind === "close-position" ? dexName(item.dex) : symbolOf(item.mint);
    const description = item.kind === "close-position" ? fillCopy(copy.positionAccount, { dex: dexName(item.dex) })
      : isSweep(item) ? fillCopy(copy.sweepAccount, { token: label }) : copy.emptyAccount;
    const balance = item.kind === "close-position" ? "—" : isSweep(item) ? formatRawAmount(item.amount, item.decimals) : "0";
    return <li key={item.id} className="flex items-start gap-3 border-t border-white/10 py-2.5 first:border-t-0">
      <input type="checkbox" className="mt-1 h-4 w-4 accent-[#ffe14d]" checked={selected.has(item.id)} disabled={busy} onChange={() => state.toggle(item.id)}
        aria-label={label + " " + shortAddress(item.id)} data-testid="reclaim-rent-checkbox" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-cream">{label} <span className="font-mono text-[11px] font-normal text-smoke">{shortAddress(item.id)}</span></p>
        <p className="text-xs text-smoke">{description}</p>
      </div>
      <p className="w-24 shrink-0 text-right text-xs tabular-nums text-cream/80" aria-label={copy.columnBalance}>{balance}</p>
      <p className="w-24 shrink-0 text-right text-xs tabular-nums text-cream" aria-label={copy.columnRent}>{lamportsToSol(item.rentLamports, 6)} SOL</p>
    </li>;
  };
  return <ActionDialog open={open} onClose={onClose} title={copy.title} testId="reclaim-rent-popup" size="md" dismissible={!busy}>
    <div className="space-y-4 text-sm text-smoke">
      <p>{copy.intro}</p>
      {!connected ? <div className="flex flex-wrap items-center gap-3">
        <p className="text-cream/80">{copy.connect}</p>
        <button type="button" className={primary} onClick={onConnect} disabled={restoring}>{copy.connectButton}</button>
      </div> : <>
        {state.scanning && !scan && <p role="status" className="flex items-center gap-2"><LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin motion-reduce:animate-none" />{copy.scanning}</p>}
        {state.scanFailed && <p role="alert" className="text-cream">{copy.scanFailed}</p>}
        {scan && !items.length && !state.scanning && <p role="status" data-testid="reclaim-rent-empty">{copy.nothing}</p>}
        {items.length > 0 && <>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <p className="font-semibold text-cream" data-testid="reclaim-rent-summary">{fillCopy(copy.selectedSummary, { count: totals.count, sol: lamportsToSol(totals.rentLamports) })}</p>
            <span className="flex gap-3">
              <button type="button" className="underline underline-offset-2 disabled:opacity-40" disabled={busy} onClick={() => state.setAll(items.map((item) => item.id))}>{copy.selectAll}</button>
              <button type="button" className="underline underline-offset-2 disabled:opacity-40" disabled={busy} onClick={() => state.setAll([])}>{copy.selectNone}</button>
            </span>
          </div>
          <div className="flex justify-between px-7 text-[11px] uppercase tracking-wide text-smoke"><span>{copy.columnAccount}</span><span className="flex gap-3"><span className="w-24 text-right">{copy.columnBalance}</span><span className="w-24 text-right">{copy.columnRent}</span></span></div>
          <ul className="max-h-[40vh] overflow-y-auto rounded-2xl border border-white/10 px-3" data-testid="reclaim-rent-list">{items.map(row)}</ul>
          {hasUnticked && <p className="text-xs">{copy.stablecoinNote}</p>}
        </>}
        {keptCount > 0 && items.length > 0 && <p className="text-xs">{fillCopy(copy.keptNote, { count: keptCount })}</p>}
        {scan?.incomplete && <p className="text-xs">{copy.incomplete}</p>}
        {progressText && <p role="status" className="flex items-center gap-2 text-cream"><LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin motion-reduce:animate-none" />{progressText}</p>}
        {resultText && <p role="status" className="text-cream" data-testid="reclaim-rent-result">{resultText}</p>}
        {resultProblem && <p role="alert" className="text-cream">{resultProblem}</p>}
        {state.runError && <p role="alert" className="text-cream">{copy.failed}</p>}
        <p className="text-xs">{fillCopy(copy.feeNote, { fee: reclaimMaxNetworkFeeSol() })}</p>
        <div className="flex flex-wrap gap-3">
          <button type="button" className={primary} disabled={busy || state.scanning || !totals.count}
            onClick={() => void state.start(selectedItems(items, selected))} data-testid="reclaim-rent-submit">{fillCopy(copy.reclaim, { sol: lamportsToSol(totals.rentLamports) })}</button>
          <button type="button" className={secondary} disabled={busy || state.scanning} onClick={() => state.rescan()}>{copy.scanAgain}</button>
          <button type="button" className={secondary} disabled={busy} onClick={onClose}>{copy.close}</button>
        </div>
      </>}
    </div>
  </ActionDialog>;
}
