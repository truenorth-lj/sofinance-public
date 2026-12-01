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

  it("keeps the plan capability off (Calculate hidden; Plan shows no projection), and sets no LP fee share", () => {
    expect(poolPlanCapability({ protocol: "orca-whirlpool" })?.supported).toBe(false);
    expect(poolSupportsCalculator({ protocol: "orca-whirlpool" })).toBe(false);
    // Every Orca APR we show is already net of the 13% protocol fee (see the PR notes), so no extra share applies.
    expect(orcaWhirlpoolDescriptor.meta.planLpFeeShare).toBeUndefined();
  });
});
