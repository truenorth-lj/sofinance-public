import { describe, expect, it } from "vitest";
import { planPoolTerms } from "@/lib/lp-plan-pool-terms";
import { poolPlanCapability, poolSupportsCalculator } from "@/lib/unified-pools/plan-support";
import { orcaWhirlpoolDescriptor, orcaWhirlpoolDescriptorFor } from "./descriptor";

describe("Orca and Plan", () => {
  it("where money ops are off (preview), states why Plan can't open an Orca position, so the Create link is never the Raydium one", () => {
    const readOnly = orcaWhirlpoolDescriptorFor(false);
    const ui = readOnly.ui!;
    expect(ui.planOpenUnavailableReason).toBe("Opening Orca positions isn't available yet");
    const terms = planPoolTerms({ descriptor: readOnly, useDescriptorPlanTerms: ui.useDescriptorPlanTerms, listOpenReason: ui.planOpenUnavailableReason ?? null });
    expect(terms.open).toEqual({ supported: false, reason: "Opening Orca positions isn't available yet" });
  });

  it("in production (money ops on), Plan's open terms come from the Orca descriptor, with no unavailable reason", () => {
    const ui = orcaWhirlpoolDescriptor.ui!;
    expect(ui.planOpenUnavailableReason).toBeUndefined();
    expect(ui.useDescriptorPlanTerms).toBe(true);
    const terms = planPoolTerms({ descriptor: orcaWhirlpoolDescriptor, useDescriptorPlanTerms: ui.useDescriptorPlanTerms, listOpenReason: null });
    expect(terms.open).toEqual(orcaWhirlpoolDescriptor.capabilities.open);
    expect(terms.open.supported).toBe(true);
  });

  it("supports Plan and Calculate with the 87% LP fee share while money ops are on, and not when they are off", () => {
    expect(poolPlanCapability({ protocol: "orca-whirlpool" })?.supported).toBe(true);
    expect(poolSupportsCalculator({ protocol: "orca-whirlpool" })).toBe(true);
    // Orca keeps 13% of every curated pool's swap fee (Orca API protocolFeeRate 1300), so LPs keep 87%.
    expect(orcaWhirlpoolDescriptor.meta.planLpFeeShare).toBe(0.87);
    const terms = planPoolTerms({ descriptor: orcaWhirlpoolDescriptor, useDescriptorPlanTerms: orcaWhirlpoolDescriptor.ui!.useDescriptorPlanTerms, listOpenReason: null });
    expect(terms.lpFeeShare).toBe(0.87);
    expect(orcaWhirlpoolDescriptorFor(false).capabilities.plan.supported).toBe(false);
  });
});
