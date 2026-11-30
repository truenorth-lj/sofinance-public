import { MIN_SOL_LAMPORTS } from "@sofinance/engine/ids";
import type { CompoundSummary } from "@sofinance/engine/compound-types";

/**
 * One in-flight or about-to-sign compound's claim on the shared fee-payer SOL balance.
 * Harvest-account rents are unique per transaction (new isolated accounts) and always add.
 * User / fee ATAs are keyed by address so two overlapping txs that would create the same
 * account only reserve its rent once (the first landing pays it; later creates are idempotent).
 * Placeholder registry ATA keys must be unique per row so two Meteora rows do not collapse.
 */
export type SolBudgetSlice = {
  harvestRentLamports: number;
  feeLamports: number;
  /** Flat extra already included in a prepared `maxSolDebitLamports` (e.g. the 100_000 buffer). */
  bufferLamports: number;
  ataRents: readonly { address: string; lamports: number }[];
};

export type SolBudgetTotals = {
  harvestRentLamports: number;
  feeLamports: number;
  ataRentLamports: number;
  bufferLamports: number;
  totalLamports: number;
};

export function aggregateSolBudget(slices: readonly SolBudgetSlice[]): SolBudgetTotals {
  let harvestRentLamports = 0;
  let feeLamports = 0;
  let bufferLamports = 0;
  const atas = new Map<string, number>();
  for (const slice of slices) {
    harvestRentLamports += slice.harvestRentLamports;
    feeLamports += slice.feeLamports;
    bufferLamports += slice.bufferLamports;
    for (const ata of slice.ataRents) {
      if (!ata.address || ata.lamports <= 0) continue;
      atas.set(ata.address, Math.max(atas.get(ata.address) ?? 0, ata.lamports));
    }
  }
  const ataRentLamports = [...atas.values()].reduce((sum, lamports) => sum + lamports, 0);
  return {
    harvestRentLamports, feeLamports, ataRentLamports, bufferLamports,
    totalLamports: harvestRentLamports + feeLamports + ataRentLamports + bufferLamports,
  };
}

/** Typical Token / Token-2022 ATA rent, used when a registry row has no per-account breakdown. */
export const TYPICAL_ATA_RENT_LAMPORTS = 2_039_280;

/** Expected fee-payer debit of a reserved slice, not including the reservation buffer. */
export function solBudgetDebitLamports(slice: SolBudgetSlice) {
  const totals = aggregateSolBudget([slice]);
  return totals.totalLamports - totals.bufferLamports;
}

export function solBudgetFromCompoundSummary(summary: Pick<CompoundSummary,
  "feeLamports" | "rentLamports" | "maxSolDebitLamports" | "compoundAccounts" | "state" | "feeWallet"
  | "nonRefundableRentLamports" | "swaps" | "createdAtaAddresses" | "positionMint"
>): SolBudgetSlice {
  const harvestRentLamports = summary.compoundAccounts.reduce((sum, account) => sum + account.rentLamports, 0);
  const leftover = Math.max(0, summary.rentLamports - harvestRentLamports);
  // Only reserve rent for ATAs this transaction would create. Already-existing reward ATAs are omitted.
  const created = summary.createdAtaAddresses
    ?? (leftover > 0 && summary.positionMint ? [`new-reward-ata:${summary.positionMint}`] : []);
  const ataRents: { address: string; lamports: number }[] = [];
  if (leftover > 0 && created.length) {
    const share = Math.floor(leftover / created.length);
    created.forEach((address, index) => {
      ataRents.push({ address, lamports: share + (index === 0 ? leftover - share * created.length : 0) });
    });
  } else if (leftover > 0) {
    ataRents.push({ address: `new-reward-ata:${summary.positionMint ?? "unknown"}`, lamports: leftover });
  }
  const feeAta = Number(summary.nonRefundableRentLamports ?? 0);
  if (feeAta > 0) {
    const mint = summary.swaps?.[0]?.inputMint ?? "fee-ata";
    ataRents.push({ address: `fee:${summary.feeWallet ?? "unknown"}:${mint}`, lamports: feeAta });
  }
  const accounted = harvestRentLamports + leftover + feeAta + summary.feeLamports;
  const bufferLamports = Math.max(0, Number(summary.maxSolDebitLamports) - accounted);
  return { harvestRentLamports, feeLamports: summary.feeLamports, bufferLamports, ataRents };
}

/**
 * Conservative slice when a registry (non-Raydium) row has no harvest-account breakdown.
 * `ataKey` must be unique per row (the position key, or the real ATA address) so two rows
 * do not share the placeholder and collapse to one rent reservation.
 */
export function solBudgetFromNetworkFee(feeLamports: number, possibleNewAtas = 1, ataKey?: string): SolBudgetSlice {
  const key = ataKey ?? `registry-ata-budget:${feeLamports}:${possibleNewAtas}`;
  return {
    harvestRentLamports: 0,
    feeLamports,
    bufferLamports: 100_000,
    ataRents: possibleNewAtas > 0
      ? [{ address: key, lamports: TYPICAL_ATA_RENT_LAMPORTS * possibleNewAtas }]
      : [],
  };
}

export function solBudgetNeededLamports(slices: readonly SolBudgetSlice[], reserveLamports = MIN_SOL_LAMPORTS) {
  return BigInt(aggregateSolBudget(slices).totalLamports) + BigInt(reserveLamports);
}

export const INSUFFICIENT_SOL_FOR_BATCH =
  "There is not enough SOL in the wallet to cover the network fees, harvest-account rent, and possible token-account rent of the positions still in flight plus this one, while leaving a small SOL reserve.";

export const SOL_BALANCE_UNKNOWN =
  "Unable to read the wallet's SOL balance, so this compound was not sent.";

export function assertSolBudget(balanceLamports: bigint, slices: readonly SolBudgetSlice[], reserveLamports = MIN_SOL_LAMPORTS) {
  const needed = solBudgetNeededLamports(slices, reserveLamports);
  if (balanceLamports < needed) {
    const error = new Error(INSUFFICIENT_SOL_FOR_BATCH) as Error & { shortfallLamports: bigint };
    error.shortfallLamports = needed - balanceLamports;
    throw error;
  }
  return needed;
}
