import { describe, expect, it } from "vitest";
import { dexDescriptors } from "./client";

/**
 * A venue SoFinance supports gets everything the others have (LJ 2026-12-06: "adding a venue means all of it"). This pins the
 * shared money surface of the registry venues so a new venue, or a regression, cannot quietly drop one. Raydium keeps its native
 * flows (its descriptor capabilities are the generic-route ones, which are off). Differences that are known and listed here are
 * tracked, not hidden: add a venue to an exemption only with the reason.
 */
const REGISTRY_VENUES = ["meteora-dlmm", "orca-whirlpool", "byreal-clmm"] as const;
const MONEY_CAPABILITIES = ["open", "deposit", "withdraw", "claim", "compound"] as const;
/** Read side every venue serves: Plan / Calculate (each venue's `poolDailyApr` series) and the position Performance tab. */
const READ_CAPABILITIES = ["plan", "performance"] as const;
/** Capability -> venues that do not have it yet, with why. */
const KNOWN_GAPS: Record<string, readonly string[]> = {
};

describe("registry venue parity", () => {
  const descriptors = REGISTRY_VENUES.map((id) => [id, dexDescriptors.descriptorFor(id)!] as const);

  it.each(MONEY_CAPABILITIES)("every registry venue supports %s", (capability) => {
    for (const [id, descriptor] of descriptors) {
      expect(descriptor.capabilities[capability].supported, `${id} ${capability}`).toBe(true);
    }
  });

  it.each(READ_CAPABILITIES)("every registry venue supports %s", (capability) => {
    for (const [id, descriptor] of descriptors) {
      expect(descriptor.capabilities[capability].supported, `${id} ${capability}`).toBe(true);
    }
  });

  it("every registry venue lists the same deposit inputs (pool tokens, USDC, USDT, SOL)", () => {
    const [first, ...rest] = descriptors.map(([, descriptor]) => descriptor.meta.depositInputs);
    for (const inputs of rest) expect(inputs).toEqual(first);
    expect(first!.poolTokens).toBe(true);
    expect(first!.extra.map((token) => token.symbol)).toEqual(["USDC", "USDT", "SOL"]);
  });

  it("the swap fee is 10 bps and only on a swapped leg, on every venue that swaps", () => {
    for (const [id, descriptor] of descriptors) {
      const policy = descriptor.meta.feePolicy;
      expect(policy.open, id).toEqual({ kind: "swap-input-bps", bps: 10 });
      expect(policy.add, id).toEqual({ kind: "swap-input-bps", bps: 10 });
      expect(policy.withdrawPoolTokens, id).toEqual({ kind: "none" });
      expect(policy.withdrawUsdc, id).toEqual({ kind: "swap-output-bps", bps: 10 });
      expect(policy.claim, id).toEqual({ kind: "none" });
    }
  });

  // Empty while every venue has everything; a new gap goes in KNOWN_GAPS with its reason and this pins it.
  it.each(Object.entries(KNOWN_GAPS).length > 0 ? Object.entries(KNOWN_GAPS) : [["(none)", [] as readonly string[]] as const])("%s is on everywhere except the listed gaps", (capability, gaps) => {
    if (capability === "(none)") return;
    for (const [id, descriptor] of descriptors) {
      const supported = (descriptor.capabilities as unknown as Record<string, { supported: boolean }>)[capability]!.supported;
      expect(supported, `${id} ${capability}`).toBe(!gaps.includes(id));
    }
  });
});
