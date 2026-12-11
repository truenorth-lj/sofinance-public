import { describe, expect, it } from "vitest";
import { buildPlanComparison, planEntryCost } from "@/lib/lp-plan-yield";
import { PLAN_SHARE_BASIS, endShares } from "@/lib/lp-plan-shares";
import { comparisonChartView, readyChartLabels } from "./comparison-chart-model";

function plan(input: { days: number; sampleDays?: number; windowDays?: number; aprPct?: string }) {
  return buildPlanComparison({
    capital: "1000",
    days: input.days,
    aprPct: input.aprPct ?? "36.5",
    sampleDays: input.sampleDays ?? 29,
    aprWindowDays: input.windowDays ?? 30,
    entryCost: planEntryCost("1000"),
  });
}

describe("comparison chart model", () => {
  it("keeps the USDC view plain and adds share texts in the shares view", () => {
    const comparison = plan({ days: 30 });
    const low = plan({ days: 30, aprPct: "10" });
    expect(comparisonChartView(false, comparison, null, low)).toEqual({ low });
    const shares = comparisonChartView(true, comparison, "TSLA", null);
    expect(shares.low).toBeNull();
    expect(shares.holdText).toBe(`hold ${PLAN_SHARE_BASIS} TSLA`);
    expect(shares.endText).toContain("TSLA");
    expect(shares.toDisplay?.("0")).toBe(0);
  });

  it("labels the end value, vs-hold and accessible text in USDC", () => {
    const comparison = plan({ days: 12, windowDays: 7 });
    const labels = readyChartLabels(false, comparison, null, null);
    expect(labels.vsHold.endsWith(" USDC")).toBe(true);
    expect(labels.ariaLabel).toBe(`SoFinance estimated ${labels.endLabel} USDC versus hold after 12 days`);
    expect(labels.beInPeriod).toBe(10);
    expect(labels.lowInRange).toBeNull();
  });

  it("labels per basis held in shares and keeps the low band only for the same period", () => {
    const comparison = plan({ days: 30 });
    const sameDays = plan({ days: 30, aprPct: "10" });
    const otherDays = plan({ days: 60, aprPct: "10" });
    const labels = readyChartLabels(true, comparison, "TSLA", sameDays);
    expect(labels.vsHold).toMatch(new RegExp(`TSLA per ${PLAN_SHARE_BASIS} held$`));
    expect(labels.endLabel.endsWith(" TSLA")).toBe(true);
    expect(labels.endLabel).toContain(endShares(comparison).slice(0, 3));
    expect(labels.ariaLabel).toContain(`per ${PLAN_SHARE_BASIS} held versus hold after 30 days`);
    expect(labels.lowInRange).toBe(sameDays);
    expect(readyChartLabels(true, comparison, "TSLA", otherDays).lowInRange).toBeNull();
  });

  it("flags a sample with no complete day as thin", () => {
    expect(readyChartLabels(false, plan({ days: 30, sampleDays: 0 }), null, null).thin).toBe(true);
    expect(readyChartLabels(false, plan({ days: 30, sampleDays: 29 }), null, null).thin).toBe(false);
  });
});
