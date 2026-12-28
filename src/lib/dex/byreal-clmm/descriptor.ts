import { isByrealMoneyOpsEnabled } from "@/lib/protocol-flags";
import { NOT_AVAILABLE_MESSAGE, SUPPORTED, unsupported } from "@/lib/unified-positions/model";
import { JUPITER_SWAP_SLIPPAGE_ROW } from "../add-ui";
import { SOLANA_DEPOSIT_EXTRA_INPUTS } from "../deposit-inputs";
import { conversionFeeLine, solanaDepositFeeHelp } from "../../solana-fee-copy";
import type { DexDescriptor } from "../types";
import { BYREAL_CLMM_FEE_POLICY, BYREAL_SWAP_FEE_BPS } from "./fee-policy";

const NOT_YET = NOT_AVAILABLE_MESSAGE;

/** Copied as data so this file stays client-safe and shared DEX files can name the venue from simulation logs. */
export const BYREAL_CLMM_PROGRAM_ID = "REALQqNEomY6cQGZJUGwywTBD2UmDT32rZcNnfxQ5N2";

/**
 * Byreal CLMM, client-safe. One pool (SPCX/SPCXx). Open is two steps: an empty position,
 * then the deposit. Add, partial reduce, full close, claim and compound are on when money ops are on.
 * Claim is a zero-liquidity decrease (a decrease sends the position's accrued fees); compound is that claim, one
 * Jupiter leg for the lopsided side, and an increase, in one transaction.
 *
 * `moneyOps` follows `isByrealMoneyOpsEnabled()` in the app (on in production and development,
 * off in preview). Tests build either variant explicitly.
 */
export function byrealClmmDescriptorFor(moneyOps: boolean): DexDescriptor {
  const on = (value: typeof SUPPORTED) => (moneyOps ? value : unsupported(NOT_YET));
  return Object.freeze({
    id: "byreal-clmm",
    chain: "solana",
    displayName: "Byreal",
    meta: Object.freeze({
      rangeUnit: "tick" as const,
      maxRangeUnitsPerPosition: null,
      rangeUnitBounds: Object.freeze({ min: -443_636, max: 443_636 }),
      openSteps: moneyOps ? Object.freeze({ min: 2, max: 2 }) : Object.freeze({ min: 1, max: 1 }),
      rent: !moneyOps ? null : Object.freeze({
        refundableOnClose: true,
        /** Position (281 B, 2,077,720) + NFT mint with metadata (460 B, 2,987,040) + NFT account (170 B, 1,513,840) = 6,578,600 lamports. */
        disclosure: "Opening sets aside about 0.0066 SOL as position rent. You get it back when you fully withdraw. Tick-array storage added for your range is shared with the pool and is not returned.",
        planEstimateSol: "0.0066",
      }),
      /** Byreal's amm config keeps 20% of each swap fee (protocol + fund cuts, read on chain): LPs keep 80%. Plan scales a gross fee window by it. */
      planLpFeeShare: 0.8,
      approvals: "none" as const,
      positionCosigner: moneyOps ? "nft-mint" as const : "none" as const,
      addressCase: "exact" as const,
      feePolicy: BYREAL_CLMM_FEE_POLICY,
      feeCopy: Object.freeze({
        open: solanaDepositFeeHelp(BYREAL_SWAP_FEE_BPS),
        add: solanaDepositFeeHelp(BYREAL_SWAP_FEE_BPS),
        withdrawUsdc: conversionFeeLine(BYREAL_SWAP_FEE_BPS),
      }),
      /** Same inputs as Raydium, Meteora and Orca: the pool's two, USDC, USDT and native SOL. */
      depositInputs: moneyOps
        ? Object.freeze({ poolTokens: true, extra: SOLANA_DEPOSIT_EXTRA_INPUTS })
        : Object.freeze({ poolTokens: true, extra: Object.freeze([]) }),
      ...(moneyOps ? { addUi: Object.freeze({ fixedSwapSlippage: JUPITER_SWAP_SLIPPAGE_ROW }) } : {}),
    }),
    capabilities: Object.freeze({
      open: on(SUPPORTED),
      deposit: on(SUPPORTED),
      withdraw: moneyOps
        ? Object.freeze({ supported: true as const, partial: true, partialLeavesFees: false })
        : Object.freeze({ supported: false as const, reason: NOT_YET }),
      withdrawOutputs: moneyOps ? Object.freeze(["pool-tokens"] as const) : Object.freeze([] as const),
      claim: on(SUPPORTED),
      /** Claim, swap the lopsided part of the fees (fee rule `compound`), increase liquidity: one transaction. */
      compound: on(SUPPORTED),
      /** /app/plan and the Calculate dialog: the daily fee APR series from GeckoTerminal volume and the pool's on-chain fee (module `poolDailyApr`). */
      plan: on(SUPPORTED),
      /** Position performance (Portfolio figures, Performance tab, MCP): receipts parsed with the Raydium event reader. Read-only, so on even when money ops are off, like Orca's. */
      performance: SUPPORTED,
      exitPreview: unsupported(NOT_YET),
      rangeDisplay: "price" as const,
      manualAdd: false,
      signer: "solana-wallet" as const,
    }),
    ui: Object.freeze({
      openUi: moneyOps ? "registry" as const : "none" as const,
      useDescriptorPlanTerms: moneyOps,
      listPositions: true,
      /** Same protocol range-APR route as the other non-Raydium venues. Not the saved RWA list. */
      rangeApr: Object.freeze({ route: "protocol" as const, cacheScope: "protocol" as const }),
    }),
  });
}

export const byrealClmmDescriptor: DexDescriptor = byrealClmmDescriptorFor(isByrealMoneyOpsEnabled());
