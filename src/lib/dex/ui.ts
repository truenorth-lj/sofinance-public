/**
 * Client-safe DEX UI lookup (Phase E-move, docs/refactor/phase-e-dex-registry.md §2.2).
 *
 * Resolution: a registered descriptor's `ui` if present, else `{ openUi: "none", useDescriptorPlanTerms: false }`.
 * No stub descriptors and no invented `feePolicy`. `showHighestRange` / `nullFeeLabel` stay on
 * `CHAIN_META`.
 *
 * `normalizeDexId` maps only canonical ids; unknown spellings receive DEFAULT_UI.
 */
import { DEX_DESCRIPTORS } from "./descriptors";
import type { Capability } from "@/lib/unified-positions/model";
import { feeRuleBps, normalizeDexId, type DexDescriptor, type DexUi } from "./types";

const DEFAULT_UI: DexUi = Object.freeze({ openUi: "none", useDescriptorPlanTerms: false });

type UiForDeps = {
  descriptorFor?: (id: string) => { ui?: DexUi } | null;
};

function defaultDescriptorFor(id: string) {
  const canonical = normalizeDexId(id);
  return canonical ? DEX_DESCRIPTORS.find((descriptor) => descriptor.id === canonical) ?? null : null;
}

/** UI record for a canonical DEX id; unknown spellings receive DEFAULT_UI. */
export function uiFor(protocol: string, deps: UiForDeps = {}): DexUi {
  const canonical = normalizeDexId(protocol);
  const descriptor = (deps.descriptorFor ?? defaultDescriptorFor)(canonical ?? protocol);
  if (descriptor?.ui) return descriptor.ui;
  return DEFAULT_UI;
}

/** Capability for the UI's actual open contract; undeclared native/RHC shells retain their existing behavior. */
export function openCapabilityFor(descriptor: Pick<DexDescriptor, "capabilities" | "nativeCapabilities" | "ui"> | null | undefined): Capability | undefined {
  if (descriptor?.ui?.openUi === "native-modal") return descriptor.nativeCapabilities?.open;
  if (descriptor?.ui?.openUi === "rhc-dialog") return undefined;
  return descriptor?.capabilities.open;
}

/**
 * Public list / AEO name for a DEX. Uses the registered descriptor's display name, and adds "DLMM" when the
 * protocol counts ranges in bins and the badge is only the short brand (in-app Meteora stays "Meteora").
 */
export function publicDexLabel(protocol: string): string {
  const canonical = normalizeDexId(protocol);
  const descriptor = defaultDescriptorFor(canonical ?? protocol);
  if (!descriptor) return protocol;
  if (descriptor.meta.rangeUnit === "bin" && !/\bDLMM\b/.test(descriptor.displayName)) {
    return `${descriptor.displayName} DLMM`;
  }
  return descriptor.displayName;
}

/** Registered descriptor for a venue, or null when the id is unknown. */
export function descriptorFor(protocol: string): DexDescriptor | null {
  const canonical = normalizeDexId(protocol);
  return defaultDescriptorFor(canonical ?? protocol);
}

/**
 * Whether this venue can open or deposit from a single token (an extra input such as USDC, or an
 * open UI that swaps one token into the pair). False when open is unavailable.
 */
export function venueSingleTokenDeposit(protocol: string): boolean {
  const descriptor = descriptorFor(protocol);
  if (!descriptor) return false;
  const openUi = descriptor.ui?.openUi ?? "none";
  if (openUi === "none") return false;
  if (descriptor.meta.depositInputs.extra.length > 0) return true;
  // RHC open takes one token and swaps into the pair; extras stay empty because Add is not offered.
  return openUi === "rhc-dialog";
}

/** Claim-rule rate in bps. A performance fee would be charged here; current venues charge none. */
export function venueClaimFeeBps(protocol: string): number {
  const descriptor = descriptorFor(protocol);
  return descriptor ? feeRuleBps(descriptor.meta.feePolicy.claim) : 0;
}

/** True for venues whose listed same-asset crypto pools are not in the Solana/RHC SEO set. */
export function venueListsPublicCryptoPools(protocol: string): boolean {
  return descriptorFor(protocol)?.meta.listsPublicCryptoPools === true;
}

