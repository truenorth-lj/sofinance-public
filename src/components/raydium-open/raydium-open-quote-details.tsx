"use client";

import { ChevronDown } from "lucide-react";
import { formatAmount } from "@sofinance/engine/amount";
import { formatPositionPriceRange, tokenSymbol } from "@/lib/position-label";
import type { OpenPositionPair } from "../use-open-position-controller";
import { FieldLabel } from "./raydium-open-field-label";
import type { RaydiumOpenState } from "./use-raydium-open";

/** The quote box: min token amounts, aligned range, range status, total cost, and the collapsible rent and fee details. */
export function RaydiumOpenQuoteDetails({ pair, state }: { pair: OpenPositionPair; state: RaydiumOpenState }) {
  const { all, copy, controller: c, quote, cost, totalCostHelp, lamports } = state;
  const { totalCostPercent, inputSymbol, detailWarnings, upfrontCost } = cost;
  if (!quote) return null;
  return (
    <div className="mt-4 rounded-2xl border border-white/10 bg-white/[0.04] p-3 text-xs text-cream/80">
      <dl className="space-y-2">
        <div className="flex justify-between gap-3"><FieldLabel label="Token A" /><dd>{formatAmount(quote.minOutA, quote.decimalsA)} {tokenSymbol(quote.mintA, undefined, quote.symbolA ?? pair.symbolA)}</dd></div>
        <div className="flex justify-between gap-3"><FieldLabel label="Token B" /><dd>{formatAmount(quote.minOutB, quote.decimalsB)} {tokenSymbol(quote.mintB, undefined, quote.symbolB ?? pair.symbolB)}</dd></div>
        <div className="flex justify-between gap-3"><FieldLabel label="Aligned range" /><dd>{formatPositionPriceRange(quote)}</dd></div>
        <div className="flex justify-between gap-3"><FieldLabel label="Status" /><dd>{all.modal.rangeStatus(quote.rangeSide) ?? "—"}</dd></div>
        <div className="flex justify-between gap-3"><FieldLabel label="Total cost" help={totalCostHelp} /><dd>{totalCostPercent === null ? "—" : `~${totalCostPercent}%`}</dd></div>
      </dl>
      <details className="group mt-3 border-t border-white/12 pt-3">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded text-smoke focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cream/70 [&::-webkit-details-marker]:hidden">
          <span>{copy.feesDetails}</span>
          <span className="inline-flex items-center gap-2 text-cream/80">
            <span>{copy.upfront(lamports(upfrontCost))}</span>
            <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" aria-hidden="true" />
          </span>
        </summary>
        <dl className="mt-3 space-y-2">
          <div className="flex justify-between gap-3"><FieldLabel label="Quote validity" /><dd>{c.fresh ? copy.secondsLeft(Math.max(0, Math.ceil((quote.expiresAt - c.now) / 1000))) : copy.expired}</dd></div>
          <div className="flex justify-between gap-3"><FieldLabel label="Refundable rent (NFT)" /><dd>{lamports(quote.rent.refundableLamports)}</dd></div>
          {BigInt(quote.rent.walletTokenAccountLamports ?? "0") > 0n && <div className="flex justify-between gap-3"><FieldLabel label="Wallet token account rent" /><dd>{lamports(quote.rent.walletTokenAccountLamports!)}</dd></div>}
          <div className="flex justify-between gap-3"><FieldLabel label="Non-refundable rent" /><dd>{lamports(quote.rent.nonRefundableLamports)}</dd></div>
          <div className="flex justify-between gap-3"><FieldLabel label="Network fee (est.)" /><dd>{lamports(quote.networkFeeLamportsEstimate)}</dd></div>
          <div className="flex justify-between gap-3"><FieldLabel label="Wallet SOL" /><dd>{lamports(quote.solLamports)}</dd></div>
          {quote.feeBps > 0 && <div className="flex justify-between gap-3"><FieldLabel label="Protocol fee" /><dd>{formatAmount(quote.feeAmount, quote.inputDecimals)} {inputSymbol}</dd></div>}
        </dl>
        <p className="mt-3 text-xs leading-5 text-smoke">{copy.upfrontNote}</p>
        {detailWarnings.map(warning => <p key={warning} className="mt-2 text-xs leading-5 text-smoke">{all.reason(warning)}</p>)}
      </details>
    </div>
  );
}
