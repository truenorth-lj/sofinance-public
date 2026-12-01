import { describe, expect, it } from "vitest";
import { conversionFeeLine, solanaDepositFeeHelp, swapFeePct } from "./solana-fee-copy";

describe("solana fee copy (Raydium's shipped wording, shared with Orca)", () => {
  it("renders the rate from the policy's bps", () => {
    expect(swapFeePct(10)).toBe("0.10%");
    expect(conversionFeeLine(10)).toBe("Conversion fee: 0.10% on converted tokens only");
    expect(solanaDepositFeeHelp(10)).toMatch(/^SoFinance takes 0\.10% of the part of your deposit that is swapped/);
  });
  it("keeps the banned words out", () => {
    for (const line of [conversionFeeLine(10), solanaDepositFeeHelp(10)]) {
      expect(line).not.toMatch(/backtest|\bearn|yield|\bAPY\b|guarantee|open source/i);
    }
  });
});
