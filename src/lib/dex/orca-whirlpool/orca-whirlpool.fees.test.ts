import { describe, expect, it } from "vitest";
import { bpsFeeStrategy, SOLANA_SWAP_FEE_POLICY } from "../fees";
import { raydiumClmmDescriptor } from "../raydium-clmm/descriptor";
import { feeRuleBps, type FeeOp } from "../types";
import { feeCopyFor } from "@/components/unified-positions/registry-tools";
import { meteoraDlmmDescriptor } from "../meteora-dlmm/descriptor";
import { orcaWhirlpoolDescriptorFor, ORCA_WHIRLPOOL_FEE_POLICY } from "./descriptor";

/** Banned in fee copy (glossary): no promise words, no performance language. "Fees not guaranteed" is the only allowed form. */
const BANNED = /backtest|\bearn|yield|\bAPY\b|guarantee|open source/i;

describe("Orca fee policy (LJ 2026-11-30 17:00: exactly Raydium's)", () => {
  it("is the very same policy object as Raydium CLMM, read-only and with money ops on", () => {
    expect(ORCA_WHIRLPOOL_FEE_POLICY).toBe(SOLANA_SWAP_FEE_POLICY);
    expect(raydiumClmmDescriptor.meta.feePolicy).toBe(SOLANA_SWAP_FEE_POLICY);
    for (const moneyOps of [true, false]) expect(orcaWhirlpoolDescriptorFor(moneyOps).meta.feePolicy).toBe(raydiumClmmDescriptor.meta.feePolicy);
  });

  it("charges 10 bps on the swapped legs of open / add / compound and on withdraw-to-USDC legs; claim and original-token withdraw are free", () => {
    const expected: Record<FeeOp, number> = { open: 10, add: 10, compound: 10, withdrawUsdc: 10, claim: 0, withdrawPoolTokens: 0 };
    for (const [op, bps] of Object.entries(expected) as [FeeOp, number][]) expect(feeRuleBps(ORCA_WHIRLPOOL_FEE_POLICY[op]), op).toBe(bps);
    expect(ORCA_WHIRLPOOL_FEE_POLICY.open.kind).toBe("swap-input-bps");
    expect(ORCA_WHIRLPOOL_FEE_POLICY.compound.kind).toBe("swap-input-bps");
    const fees = bpsFeeStrategy(ORCA_WHIRLPOOL_FEE_POLICY);
    // A 1,000,000-raw swapped leg pays 1,000 (0.10%), rounded down; unswapped and free ops pay nothing.
    expect(fees.feeFor("open", 1_000_000n)).toBe(1_000n);
    expect(fees.feeFor("add", 999n)).toBe(0n);
    expect(fees.feeFor("compound", 12_345n)).toBe(12n);
    expect(fees.feeFor("withdrawUsdc", 2_000_000n)).toBe(2_000n);
    expect(fees.feeFor("claim", 10n ** 12n)).toBe(0n);
    expect(fees.feeFor("withdrawPoolTokens", 10n ** 12n)).toBe(0n);
  });
});

describe("Orca fee copy matches Raydium's", () => {
  const orca = orcaWhirlpoolDescriptorFor(true);
  it("open and add use Raydium's Protocol fee help; withdraw to USDC uses Raydium's conversion line", () => {
    const deposit = "SoFinance takes 0.10% of the part of your deposit that is swapped, in the token you deposit, as the Jupiter platform fee inside that swap. Any part deposited without a swap is not charged. There is no separate transfer to the fee wallet. This is not a performance fee on LP fees.";
    expect(feeCopyFor(orca, "open", "into the pool tokens")).toBe(deposit);
    expect(feeCopyFor(orca, "add", "into the pool tokens")).toBe(deposit);
    expect(feeCopyFor(orca, "withdrawUsdc", "")).toBe("Conversion fee: 0.10% on converted tokens only");
    expect(feeCopyFor(orca, "claim", "")).toBe("No platform fee.");
    for (const op of ["open", "add", "compound", "claim", "withdrawPoolTokens", "withdrawUsdc"] as const) {
      expect(feeCopyFor(orca, op, "into the pool tokens"), op).not.toMatch(BANNED);
    }
  });
  it("a DEX without its own copy keeps the generic line (Meteora unchanged)", () => {
    expect(meteoraDlmmDescriptor.meta.feeCopy).toBeUndefined();
    expect(feeCopyFor(meteoraDlmmDescriptor, "open", "into the pool tokens"))
      .toBe("A 0.1% platform fee applies only to the part we swap into the pool tokens; nothing is charged on the rest.");
  });
});
