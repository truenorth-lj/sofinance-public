import { NOT_AVAILABLE_MESSAGE, SUPPORTED, unsupported } from "@/lib/unified-positions/model";
import { SOLANA_SWAP_FEE_POLICY } from "@/lib/dex/fees";
import type { DexDescriptor, DexId } from "@/lib/dex/types";
import { BASE_CONVERSION_FEE_HELP, BASE_DEPOSIT_FEE_HELP } from "./fee-copy";
import { BASE_DEPOSIT_EXTRA_INPUTS } from "./deposit-inputs";

const NOT_YET = NOT_AVAILABLE_MESSAGE;

/** One Base concentrated-liquidity venue. Money operations stay on; the fee policy is the shared 10 bps swap rule. */
export function baseClmmDescriptor(id: DexId, displayName: string): DexDescriptor {
  return Object.freeze({
    id,
    chain: "base",
    displayName,
    meta: Object.freeze({
      rangeUnit: "tick" as const,
      maxRangeUnitsPerPosition: null,
      rangeUnitBounds: Object.freeze({ min: -887_272, max: 887_272 }),
      openSteps: Object.freeze({ min: 2, max: 10 }),
      rent: null,
      approvals: "erc20-permit2" as const,
      positionCosigner: "none" as const,
      addressCase: "lowercase" as const,
      feePolicy: SOLANA_SWAP_FEE_POLICY,
      feeCopy: Object.freeze({
        open: BASE_DEPOSIT_FEE_HELP,
        add: BASE_DEPOSIT_FEE_HELP,
        withdrawUsdc: BASE_CONVERSION_FEE_HELP,
      }),
      depositInputs: Object.freeze({ poolTokens: true, extra: BASE_DEPOSIT_EXTRA_INPUTS }),
    }),
    capabilities: Object.freeze({
      open: SUPPORTED,
      deposit: SUPPORTED,
      withdraw: Object.freeze({ supported: true as const, partial: true, partialLeavesFees: true }),
      withdrawOutputs: Object.freeze(["pool-tokens"] as const),
      claim: SUPPORTED,
      compound: SUPPORTED,
      plan: SUPPORTED,
      performance: SUPPORTED,
      exitPreview: unsupported(NOT_YET),
      rangeDisplay: "tick" as const,
      manualAdd: false,
      signer: "evm-wallet" as const,
    }),
    ui: Object.freeze({
      rangeApr: Object.freeze({ route: "protocol" as const, cacheScope: "protocol" as const }),
      openUi: "evm-dialog" as const,
      useDescriptorPlanTerms: true,
      listPositions: true,
    }),
  } satisfies DexDescriptor);
}
