import { describe, expect, it } from "vitest";
import { planPoolTerms } from "@/lib/lp-plan-pool-terms";
import { orcaWhirlpoolDescriptorFor } from "./descriptor";

const termsFor = (moneyOps: boolean) => {
  const descriptor = orcaWhirlpoolDescriptorFor(moneyOps);
  return planPoolTerms({ descriptor, useDescriptorPlanTerms: descriptor.ui!.useDescriptorPlanTerms, listOpenReason: null });
};

describe("Orca plan terms", () => {
  it("with money ops on, Plan / Calculate use the descriptor's fee and rent, not the legacy ~1% open cost", () => {
    const on = orcaWhirlpoolDescriptorFor(true);
    expect(on.ui!.useDescriptorPlanTerms).toBe(true);
    expect(on.meta.rent?.planEstimateSol).toBe("0.0071");
    const { openCost } = termsFor(true);
    expect(openCost.rowLabel).not.toMatch(/about 1%$/);
    expect(openCost.rowNote).toBe("Plus about 0.0071 SOL position rent, refunded on full close");
    expect(openCost.chart).toContain("0.0071 SOL of position rent");
  });

  it("read-only (production today) keeps descriptor plan terms off and states no rent", () => {
    const off = orcaWhirlpoolDescriptorFor(false);
    expect(off.ui!.useDescriptorPlanTerms).toBe(false);
    expect(off.meta.rent).toBeNull();
    expect(off.capabilities.plan.supported).toBe(false);
  });
});

describe("Orca plan open reason after merging #573", () => {
  it("is set read-only and dropped once money ops are on (the Create link opens Orca then)", () => {
    expect(orcaWhirlpoolDescriptorFor(false).ui!.planOpenUnavailableReason).toBe("Opening Orca positions isn't available yet");
    expect(orcaWhirlpoolDescriptorFor(true).ui!).not.toHaveProperty("planOpenUnavailableReason");
  });
});
