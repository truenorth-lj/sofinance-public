import { NOT_AVAILABLE_MESSAGE, SUPPORTED, unsupported } from "@/lib/unified-positions/model";
import { NO_FEE_POLICY } from "../fees";
import type { DexDescriptor } from "../types";

/**
 * Orca Whirlpool, client-safe (E1). Pure data: no SDK, no engine I/O, no server code.
 *
 * Read-only (LJ 2026-11-30: list the curated pools; opening is a separate PR): `openUi` is "none", plan terms stay
 * on `LEGACY_*`. My positions lists the wallet's Orca positions in the curated pools with the Performance tab; every
 * money op stays unsupported. SoFinance collects no platform fee on Orca (no Orca fee rules approved yet), so
 * `feePolicy` is the shared `NO_FEE_POLICY` — every op is `{ kind: "none" }`, not an invented rate.
 */
const NOT_YET = NOT_AVAILABLE_MESSAGE;

export const orcaWhirlpoolDescriptor: DexDescriptor = Object.freeze({
  id: "orca-whirlpool",
  chain: "solana",
  displayName: "Orca",
  meta: Object.freeze({
    rangeUnit: "tick" as const,
    /** No protocol cap analogous to DLMM's 70-bin account; the legal tick range is the bound. */
    maxRangeUnitsPerPosition: null,
    /** In-repo Whirlpool tick bounds (`ORCA_MIN_TICK` / `ORCA_MAX_TICK` in packages/engine). Copied as data so this file stays client-safe. */
    rangeUnitBounds: Object.freeze({ min: -443_636, max: 443_636 }),
    /** A Whirlpool open is a single transaction when we ship one; E1 does not open. */
    openSteps: Object.freeze({ min: 1, max: 1 }),
    /** No plan/open copy in this series (`useDescriptorPlanTerms` is false). */
    rent: null,
    approvals: "none" as const,
    positionCosigner: "none" as const,
    addressCase: "exact" as const,
    feePolicy: NO_FEE_POLICY,
    depositInputs: Object.freeze({ poolTokens: true, extra: Object.freeze([]) }),
  }),
  capabilities: Object.freeze({
    open: unsupported(NOT_YET),
    deposit: unsupported(NOT_YET),
    withdraw: Object.freeze({ supported: false, reason: NOT_YET }),
    withdrawOutputs: Object.freeze([] as const),
    claim: unsupported(NOT_YET),
    compound: unsupported(NOT_YET),
    plan: unsupported(NOT_YET),
    /** The Performance tab: the position's own on-chain history and current prices (`getOrcaPositionPerformance`). */
    performance: SUPPORTED,
    exitPreview: unsupported(NOT_YET),
    rangeDisplay: "price" as const,
    manualAdd: false,
    signer: "solana-wallet" as const,
  }),
  ui: Object.freeze({
    /** Listed rows (`rwaList`) read the cron's saved snapshot (`/api/pool-range-apr`), like Meteora's feed. */
    rangeApr: Object.freeze({ route: "protocol" as const, cacheScope: "protocol" as const, rwaListRoute: "pool" as const }),
    openUi: "none" as const,
    useDescriptorPlanTerms: false,
    /** Plan never offers the (Raydium) Create link for Orca while opening is off. */
    planOpenUnavailableReason: "Opening Orca positions isn't available yet",
  }),
} satisfies DexDescriptor);
