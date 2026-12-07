import type { PositionCashflowEvent } from "@/lib/position-performance-events";

export type ClosedFeePrice = { price: number; basis: "per-share" | "per-raw-unit" };

export type ClosedPositionTransaction = {
  blockTime: number | null;
  events: readonly PositionCashflowEvent[];
};

/** Dates and raw collected fees from stored cashflow events. No USD and no extra columns. */
export function summarizeClosedPosition(input: {
  openedAt: string | null;
  closedAt: string | null;
  transactions: readonly ClosedPositionTransaction[];
}): { openedAt: string | null; closedAt: string | null; feesCollectedA: bigint; feesCollectedB: bigint } {
  let openedAt = input.openedAt;
  let feesCollectedA = 0n;
  let feesCollectedB = 0n;
  for (const transaction of input.transactions) {
    for (const event of transaction.events) {
      if (event.kind === "open" && transaction.blockTime !== null) {
        const iso = new Date(transaction.blockTime * 1000).toISOString();
        if (!openedAt || iso < openedAt) openedAt = iso;
      }
      if (event.kind === "decrease") {
        feesCollectedA += BigInt(event.feeA);
        feesCollectedB += BigInt(event.feeB);
      }
    }
  }
  return { openedAt, closedAt: input.closedAt, feesCollectedA, feesCollectedB };
}

function sideUsd(amount: bigint, decimals: number, quote: ClosedFeePrice | null): number | null {
  if (amount === 0n) return 0;
  if (!quote || !Number.isFinite(quote.price) || quote.price < 0) return null;
  const units = quote.basis === "per-share" ? Number(amount) / 10 ** decimals : Number(amount);
  const usd = units * quote.price;
  return Number.isFinite(usd) ? usd : null;
}

/** USD value of collected fees. A missing price on a non-zero side stays unknown. */
export function collectedFeesUsd(input: {
  feeA: bigint; feeB: bigint;
  decimalsA: number; decimalsB: number;
  priceA: ClosedFeePrice | null; priceB: ClosedFeePrice | null;
}): number | null {
  const a = sideUsd(input.feeA, input.decimalsA, input.priceA);
  const b = sideUsd(input.feeB, input.decimalsB, input.priceB);
  if (a === null || b === null) return null;
  return a + b;
}
