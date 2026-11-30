import { describe, expect, it } from "vitest";
import { MIN_SOL_LAMPORTS } from "@sofinance/engine/ids";
import { TOKEN_PROGRAM_ID } from "@solana/spl-token";
import type { CompoundSummary } from "@sofinance/engine/compound-types";
import {
  aggregateSolBudget, assertSolBudget, INSUFFICIENT_SOL_FOR_BATCH, solBudgetFromCompoundSummary,
  solBudgetFromNetworkFee, solBudgetNeededLamports, TYPICAL_ATA_RENT_LAMPORTS,
} from "./sol-budget";

const account = (address: string, rent = 2_039_280) => ({
  seed: "a".repeat(32), address, mint: "11111111111111111111111111111111",
  program: TOKEN_PROGRAM_ID.toBase58(), space: 165, rentLamports: rent,
});

function summary(overrides: Partial<CompoundSummary> = {}): Pick<CompoundSummary,
  "feeLamports" | "rentLamports" | "maxSolDebitLamports" | "compoundAccounts" | "state" | "feeWallet" | "nonRefundableRentLamports" | "swaps"> {
  const harvest = [account("Ha1"), account("Ha2")];
  const rentLamports = 2 * 2_039_280;
  return {
    feeLamports: 5_000,
    rentLamports,
    maxSolDebitLamports: String(rentLamports + 5_000 + 100_000),
    compoundAccounts: harvest as CompoundSummary["compoundAccounts"],
    state: { rewards: [] } as unknown as CompoundSummary["state"],
    feeWallet: null,
    nonRefundableRentLamports: "0",
    swaps: [],
    ...overrides,
  };
}

describe("aggregateSolBudget", () => {
  it("adds harvest rent and fees across in-flight rows, and counts a shared ATA once", () => {
    const reward = "UserUsdcAta11111111111111111111111111111";
    const first = solBudgetFromCompoundSummary(summary({
      rentLamports: 2 * 2_039_280 + 2_039_280,
      maxSolDebitLamports: String(3 * 2_039_280 + 5_000 + 100_000),
      state: { rewards: [{ compounded: false, account: reward }] } as unknown as CompoundSummary["state"],
    }));
    const second = solBudgetFromCompoundSummary(summary({
      compoundAccounts: [account("Hb1"), account("Hb2")] as CompoundSummary["compoundAccounts"],
      rentLamports: 2 * 2_039_280 + 2_039_280,
      maxSolDebitLamports: String(3 * 2_039_280 + 5_000 + 100_000),
      state: { rewards: [{ compounded: false, account: reward }] } as unknown as CompoundSummary["state"],
    }));
    const totals = aggregateSolBudget([first, second]);
    expect(totals.harvestRentLamports).toBe(4 * 2_039_280);
    expect(totals.feeLamports).toBe(10_000);
    expect(totals.ataRentLamports).toBe(2_039_280);
    expect(totals.bufferLamports).toBe(200_000);
    expect(totals.totalLamports).toBe(4 * 2_039_280 + 10_000 + 2_039_280 + 200_000);
  });

  it("refuses a wallet that cannot cover in-flight rows plus this one plus the SOL reserve", () => {
    const slice = solBudgetFromCompoundSummary(summary());
    const needed = solBudgetNeededLamports([slice, slice]);
    expect(needed).toBe(BigInt(2 * (2 * 2_039_280 + 5_000 + 100_000) + MIN_SOL_LAMPORTS));
    expect(() => assertSolBudget(needed - 1n, [slice, slice])).toThrow(INSUFFICIENT_SOL_FOR_BATCH);
    expect(() => assertSolBudget(needed, [slice, slice])).not.toThrow();
  });

  it("budgets typical ATA rent for a registry row with only a network fee", () => {
    const slice = solBudgetFromNetworkFee(8_000, 1);
    expect(aggregateSolBudget([slice]).ataRentLamports).toBe(TYPICAL_ATA_RENT_LAMPORTS);
    expect(aggregateSolBudget([slice]).feeLamports).toBe(8_000);
  });
});
