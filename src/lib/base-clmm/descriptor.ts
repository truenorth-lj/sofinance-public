import { NOT_AVAILABLE_MESSAGE, SUPPORTED, unsupported } from "@/lib/unified-positions/model";
import { SOLANA_SWAP_FEE_POLICY } from "@/lib/dex/fees";
import { NO_FEE } from "@/lib/dex/types";
import type { DexDescriptor, DexId } from "@/lib/dex/types";
import { BASE_DEPOSIT_EXTRA_INPUTS } from "./deposit-inputs";
import { BASE_DEPOSIT_FEE_HELP } from "./fee-copy";

const NOT_YET = NOT_AVAILABLE_MESSAGE;
/** Base pays the pool's two tokens. There is no USDC withdrawal, so that fee line is absent. */
const BASE_FEE_POLICY = Object.freeze({ ...SOLANA_SWAP_FEE_POLICY, withdrawUsdc: NO_FEE });
const FEE_COPY = Object.freeze({
  open: BASE_DEPOSIT_FEE_HELP.en,
  add: BASE_DEPOSIT_FEE_HELP.en,
});
const FEE_COPY_ZH = Object.freeze({
  open: BASE_DEPOSIT_FEE_HELP["zh-hans"],
  add: BASE_DEPOSIT_FEE_HELP["zh-hans"],
});

/** One Base concentrated-liquidity venue. Money operations stay on; the fee policy is the shared 10 bps swap rule. */
export function baseClmmDescriptor(id: DexId, displayName: string, approvals: "erc20-permit2" | "erc20-position-manager"): DexDescriptor {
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
      approvals,
      positionCosigner: "none" as const,
      addressCase: "lowercase" as const,
      evmChainId: 8453 as const,
      listsPublicCryptoPools: true as const,
      feePolicy: BASE_FEE_POLICY,
      feeCopy: FEE_COPY,
      feeCopyZh: FEE_COPY_ZH,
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
      openUi: "registry" as const,
      useDescriptorPlanTerms: true,
      listPositions: true,
    }),
  } satisfies DexDescriptor);
}
