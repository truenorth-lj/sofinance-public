import { describe, expect, it } from "vitest";
import { planPoolTerms } from "@/lib/lp-plan-pool-terms";
import { poolPlanCapability, poolSupportsCalculator } from "@/lib/unified-pools/plan-support";
import { orcaWhirlpoolDescriptor } from "./descriptor";

describe("read-only Orca and Plan", () => {
  it("states why Plan can't open an Orca position, so the Create link is never the Raydium one", () => {
    const ui = orcaWhirlpoolDescriptor.ui!;
    expect(ui.planOpenUnavailableReason).toBe("Opening Orca positions isn't available yet");
    const terms = planPoolTerms({ descriptor: orcaWhirlpoolDescriptor, useDescriptorPlanTerms: ui.useDescriptorPlanTerms, listOpenReason: ui.planOpenUnavailableReason ?? null });
    expect(terms.open).toEqual({ supported: false, reason: "Opening Orca positions isn't available yet" });
  });

  it("keeps the plan capability off (Calculate hidden; Plan shows no projection), and sets no LP fee share", () => {
    expect(poolPlanCapability({ protocol: "orca-whirlpool" })?.supported).toBe(false);
    expect(poolSupportsCalculator({ protocol: "orca-whirlpool" })).toBe(false);
    // Every Orca APR we show is already net of the 13% protocol fee (see the PR notes), so no extra share applies.
    expect(orcaWhirlpoolDescriptor.meta.planLpFeeShare).toBeUndefined();
  });
});
