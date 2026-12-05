import { USDC_MINT } from "@sofinance/engine/ids";
import { NOT_AVAILABLE_MESSAGE, SUPPORTED, unsupported } from "@/lib/unified-positions/model";
import { JUPITER_SWAP_SLIPPAGE_ROW } from "../add-ui";
import { conversionFeeLine, solanaDepositFeeHelp } from "../../solana-fee-copy";
import type { DexDescriptor } from "../types";
import { BYREAL_CLMM_FEE_POLICY, BYREAL_SWAP_FEE_BPS } from "./fee-policy";

const NOT_YET = NOT_AVAILABLE_MESSAGE;

/**
 * Byreal CLMM, client-safe. One pool (SPCX/SPCXx). Open is two steps: an empty position,
 * then the deposit. Add, partial reduce and full close are on. Claim and compound are not:
 * a decrease already sends the position's accrued fees.
 */
export const byrealClmmDescriptor: DexDescriptor = Object.freeze({
  id: "byreal-clmm",
  chain: "solana",
  displayName: "Byreal",
  meta: Object.freeze({
    rangeUnit: "tick" as const,
    maxRangeUnitsPerPosition: null,
    rangeUnitBounds: Object.freeze({ min: -443_636, max: 443_636 }),
    openSteps: Object.freeze({ min: 2, max: 2 }),
    rent: Object.freeze({
      refundableOnClose: true,
      disclosure: "Opening sets aside about 0.0053 SOL as position rent. You get it back when you fully withdraw. Tick-array storage added for your range is shared with the pool and is not returned.",
      planEstimateSol: "0.0053",
    }),
    approvals: "none" as const,
    positionCosigner: "nft-mint" as const,
    addressCase: "exact" as const,
    feePolicy: BYREAL_CLMM_FEE_POLICY,
    feeCopy: Object.freeze({
      open: solanaDepositFeeHelp(BYREAL_SWAP_FEE_BPS),
      add: solanaDepositFeeHelp(BYREAL_SWAP_FEE_BPS),
      withdrawUsdc: conversionFeeLine(BYREAL_SWAP_FEE_BPS),
    }),
    depositInputs: Object.freeze({ poolTokens: true, extra: Object.freeze([{ id: USDC_MINT, symbol: "USDC", decimals: 6 }]) }),
    addUi: Object.freeze({ fixedSwapSlippage: JUPITER_SWAP_SLIPPAGE_ROW }),
  }),
  capabilities: Object.freeze({
    open: SUPPORTED,
    deposit: SUPPORTED,
    withdraw: Object.freeze({ supported: true as const, partial: true, partialLeavesFees: false }),
    withdrawOutputs: Object.freeze(["pool-tokens"] as const),
    claim: unsupported(NOT_YET),
    compound: unsupported(NOT_YET),
    plan: unsupported(NOT_YET),
    performance: unsupported(NOT_YET),
    exitPreview: unsupported(NOT_YET),
    rangeDisplay: "price" as const,
    manualAdd: false,
    signer: "solana-wallet" as const,
  }),
  ui: Object.freeze({
    openUi: "registry" as const,
    useDescriptorPlanTerms: true,
    listPositions: true,
  }),
});
