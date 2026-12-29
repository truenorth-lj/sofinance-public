import { describe, expect, it } from "vitest";
import { meteoraDlmmDescriptor } from "./meteora-dlmm/descriptor";
import { orcaWhirlpoolDescriptor, orcaWhirlpoolDescriptorFor } from "./orca-whirlpool/descriptor";
import { raydiumClmmDescriptor } from "./raydium-clmm/descriptor";
import type { DexDescriptor, DexUi } from "./types";
import { uiFor, openCapabilityFor, publicDexLabel, venueListsPublicCryptoPools } from "./ui";
import { LEGACY_PLAN_TERMS, planPoolTerms } from "@/lib/lp-plan-pool-terms";

/** Equivalent values in docs/refactor/phase-e-dex-registry.md §2.2, plus the alias PM decision. */
const MATRIX: Record<string, Pick<DexUi, "openUi" | "useDescriptorPlanTerms">> = {
  "meteora-dlmm": { openUi: "registry", useDescriptorPlanTerms: true },
  "raydium-clmm": { openUi: "native-modal", useDescriptorPlanTerms: false },
  "uniswap-v4-rhc": { openUi: "rhc-dialog", useDescriptorPlanTerms: false },
  // Orca money ops are on in production (preview keeps the read-only "none" / legacy variant, tested below).
  "orca-whirlpool": { openUi: "registry", useDescriptorPlanTerms: true },
};

// Descriptor plan terms: the same open-cost figure as Meteora's descriptor terms (see the Meteora assertion below).
const ORCA_PLAN_OPEN_COST_BPS = 110;

describe("uiFor (E-move registry UI)", () => {
  it("matches the §2.2 matrix for every shipped protocol", () => {
    for (const [id, expected] of Object.entries(MATRIX)) {
      expect(uiFor(id), id).toMatchObject(expected);
    }
  });

  it("Raydium keeps its Plan fallback and external URL; Meteora uses descriptor.ui, not the table", () => {
    expect(uiFor("raydium-clmm").planFallback).toBeTruthy();
    expect(uiFor("raydium-clmm").externalPoolUrl?.("pool1")).toBe("https://raydium.io/clmm/create-position/?pool_id=pool1");
    expect(uiFor("meteora-dlmm").externalPoolUrl).toBeUndefined();
    expect(uiFor("meteora-dlmm").planFallback).toBeUndefined();
    expect(meteoraDlmmDescriptor.ui).toEqual({ rangeApr: { route: "protocol", cacheScope: "protocol", rwaListRoute: "pool" },
      openUi: "registry", useDescriptorPlanTerms: true, listPriceIncludesScaledUi: true, tvlIncludesScaledUi: false,
      planOpenUnavailableReason: "Opening Meteora positions isn't available yet" });
    expect(uiFor("meteora-dlmm").listPriceIncludesScaledUi).toBe(true);
    expect(uiFor("raydium-clmm").listPriceIncludesScaledUi).toBeUndefined();
  });

  it("keeps the existing Plan restriction separate from the generic open capability", () => {
    expect(uiFor("meteora-dlmm").planOpenUnavailableReason).toBe("Opening Meteora positions isn't available yet");
    expect(meteoraDlmmDescriptor.capabilities.open.supported).toBe(true);
    expect(orcaWhirlpoolDescriptorFor(false).ui!.planOpenUnavailableReason).toBe("Opening Orca positions isn't available yet");
    for (const id of ["orca-whirlpool", "raydium-clmm", "uniswap-v4-rhc", "unknown", "rhc-uniswap-v4"]) {
      expect(uiFor(id).planOpenUnavailableReason).toBeUndefined();
    }
  });

  it("unknown ids default to none / legacy plan terms", () => {
    expect(uiFor("not-a-dex")).toEqual({ openUi: "none", useDescriptorPlanTerms: false });
    expect(uiFor("rhc-uniswap-v4")).toEqual({ openUi: "none", useDescriptorPlanTerms: false });
  });

  it("a descriptor with ui.useDescriptorPlanTerms false keeps LEGACY terms", () => {
    const legacyUi: DexUi = { openUi: "registry", useDescriptorPlanTerms: false };
    const descriptor: DexDescriptor = { ...meteoraDlmmDescriptor, ui: legacyUi };
    const ui = uiFor("meteora-dlmm", { descriptorFor: () => descriptor });
    expect(ui.useDescriptorPlanTerms).toBe(false);
    const terms = planPoolTerms({
      descriptor,
      useDescriptorPlanTerms: ui.useDescriptorPlanTerms,
      listOpenReason: null,
    });
    expect(terms.openCost.bps).toBe(LEGACY_PLAN_TERMS.openCost.bps);
    expect(terms.lpFeeShare).toBe(LEGACY_PLAN_TERMS.lpFeeShare);
    expect(terms.exits).toEqual(LEGACY_PLAN_TERMS.exits);
    // The real Meteora descriptor still uses descriptor terms.
    expect(planPoolTerms({
      descriptor: meteoraDlmmDescriptor,
      useDescriptorPlanTerms: uiFor("meteora-dlmm").useDescriptorPlanTerms,
      listOpenReason: null,
    }).openCost.bps).toBe(110);
  });

  it("Orca in production opens through the registry with descriptor plan terms, reads listed rows' saved range APR, and declares Raydium's fee policy (LJ 11/30)", () => {
    expect(uiFor("orca-whirlpool")).toEqual({
      rangeApr: { route: "protocol", cacheScope: "protocol", rwaListRoute: "pool" },
      openUi: "registry",
      useDescriptorPlanTerms: true,
    });
    expect(orcaWhirlpoolDescriptor.ui).toEqual(uiFor("orca-whirlpool"));
    // The same object as Raydium's: the 10 bps swap-input fee the live test charged (199 of 200,000 raw).
    expect(orcaWhirlpoolDescriptor.meta.feePolicy).toBe(raydiumClmmDescriptor.meta.feePolicy);
    expect(orcaWhirlpoolDescriptor.meta.feePolicy.open).toEqual({ kind: "swap-input-bps", bps: 10 });
    const terms = planPoolTerms({ descriptor: orcaWhirlpoolDescriptor, useDescriptorPlanTerms: uiFor("orca-whirlpool").useDescriptorPlanTerms, listOpenReason: null });
    expect(terms.open).toEqual({ supported: true });
    expect(terms.openCost.bps).toBe(ORCA_PLAN_OPEN_COST_BPS);
  });

  it("Orca where money ops are off (preview) stays none / legacy plan terms with the unavailable reason", () => {
    const readOnly = orcaWhirlpoolDescriptorFor(false);
    expect(readOnly.ui).toEqual({
      rangeApr: { route: "protocol", cacheScope: "protocol", rwaListRoute: "pool" },
      openUi: "none",
      useDescriptorPlanTerms: false,
      planOpenUnavailableReason: "Opening Orca positions isn't available yet",
    });
    // The same object as Raydium's, read-only or not (no money op can charge it while ops are off).
    expect(readOnly.meta.feePolicy).toBe(raydiumClmmDescriptor.meta.feePolicy);
    const terms = planPoolTerms({
      descriptor: readOnly,
      useDescriptorPlanTerms: readOnly.ui!.useDescriptorPlanTerms,
      listOpenReason: null,
    });
    expect(terms.openCost.bps).toBe(LEGACY_PLAN_TERMS.openCost.bps);
    expect(terms.lpFeeShare).toBe(LEGACY_PLAN_TERMS.lpFeeShare);
    expect(terms.exits).toEqual(LEGACY_PLAN_TERMS.exits);
  });
});

it("resolves open availability from the selected native or generic contract", () => {
  const native = { ...meteoraDlmmDescriptor, ui: { openUi: "native-modal" as const, useDescriptorPlanTerms: false },
    nativeCapabilities: { open: { supported: false as const, reason: "Native unavailable" }, positions: meteoraDlmmDescriptor.capabilities } };
  expect(openCapabilityFor(native)).toBe(native.nativeCapabilities.open);
  expect(openCapabilityFor(meteoraDlmmDescriptor)).toBe(meteoraDlmmDescriptor.capabilities.open);
  expect(openCapabilityFor({ ...native, ui: { ...native.ui, openUi: "rhc-dialog" } })).toBeUndefined();
  expect(openCapabilityFor({ ...native, nativeCapabilities: undefined })).toBeUndefined();
});

describe("publicDexLabel", () => {
  it("uses the descriptor display name and adds DLMM for bin-range DEXes", () => {
    expect(publicDexLabel("raydium-clmm")).toBe("Raydium CLMM");
    expect(publicDexLabel("meteora-dlmm")).toBe("Meteora DLMM");
    expect(publicDexLabel("uniswap-v4-rhc")).toBe("Uniswap v4");
    expect(publicDexLabel("orca-whirlpool")).toBe("Orca");
    expect(publicDexLabel("not-a-dex")).toBe("not-a-dex");
  });
});

describe("venueListsPublicCryptoPools", () => {
  it("reads the descriptor capability instead of a chain id", () => {
    expect(venueListsPublicCryptoPools("aerodrome-slipstream")).toBe(true);
    expect(venueListsPublicCryptoPools("uniswap-v3-base")).toBe(true);
    expect(venueListsPublicCryptoPools("raydium-clmm")).toBe(false);
    expect(venueListsPublicCryptoPools("uniswap-v4-rhc")).toBe(false);
  });
});

