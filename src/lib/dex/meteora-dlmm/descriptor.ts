import { NOT_AVAILABLE_MESSAGE, SUPPORTED, unsupported } from "@/lib/unified-positions/model";
import { JUPITER_SWAP_SLIPPAGE_ROW } from "../add-ui";
import { SOLANA_DEPOSIT_EXTRA_INPUTS } from "../deposit-inputs";
import { NO_FEE_POLICY } from "../fees";
import type { DexDescriptor, FeePolicy } from "../types";
import { meteoraSameAssetBins } from "./bin-price";

/**
 * Meteora DLMM, client-safe (DESIGN.md §1.3, §7). Pure data: no SDK, no engine, no server code.
 *
 * Fee rates live only here (`meta.feePolicy`); the adapter reads them through `bpsFeeStrategy`. Deposits pay the
 * rate on the swapped part of the input only (inside the Jupiter swap, into the fee wallet's pre-existing ATA for the
 * input mint); the part already in a pool token is free. Compound charges nothing (PM decision 11/1).
 */
const METEORA_DLMM_FEE_POLICY: FeePolicy = Object.freeze({
  ...NO_FEE_POLICY,
  open: Object.freeze({ kind: "swap-input-bps", bps: 10 }),
  add: Object.freeze({ kind: "swap-input-bps", bps: 10 }),
  withdrawUsdc: Object.freeze({ kind: "swap-output-bps", bps: 10 }),
});

/**
 * Shown until the PR that ships the tool (exit preview). The shared generic
 * text, never a DEX name: the UI only renders the capability's reason (PM 11/1).
 */
const NOT_YET = NOT_AVAILABLE_MESSAGE;

/** Copied as data so this file stays client-safe and shared DEX files can name the venue from simulation logs. */
export const METEORA_DLMM_PROGRAM_ID = "LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo";

export const meteoraDlmmDescriptor: DexDescriptor = Object.freeze({
  id: "meteora-dlmm",
  chain: "solana",
  displayName: "Meteora",
  meta: Object.freeze({
    rangeUnit: "bin",
    /** Bin ids for a same-asset strategy. The open form must not send CLMM ticks here. */
    priceBandToUnits: meteoraSameAssetBins,
    /** One position account (8,120 bytes) holds at most 70 bins; wider ranges are refused, never split. */
    maxRangeUnitsPerPosition: 70,
    /** lb_clmm `MIN_BIN_ID` / `MAX_BIN_ID` (±443,636). A pool's bin step can narrow this further; the adapter checks that on chain. */
    rangeUnitBounds: Object.freeze({ min: -443_636, max: 443_636 }),
    /** 1/2 setup (create the position account), 2/2 deposit (swap legs + add liquidity). */
    openSteps: Object.freeze({ min: 2, max: 2 }),
    rent: Object.freeze({
      refundableOnClose: true,
      disclosure: "Opening sets aside about 0.042 SOL as position rent. You get it back when you fully withdraw.",
      /** 41,899,840 lamports: the refundable rent the adapter quotes for a 60-bin position (contract suite; PM review of #290). */
      planEstimateSol: "0.0419",
    }),
    approvals: "none",
    /** The new position account is a fresh keypair the browser creates and signs with (never sent to the server). */
    positionCosigner: "ephemeral-keypair",
    addressCase: "exact",
    /** datapi `pool_config.protocol_fee_pct` is 10 on the listed pools: LPs keep 90% of each swap fee. */
    planLpFeeShare: 0.9,
    feePolicy: METEORA_DLMM_FEE_POLICY,
    /** Same inputs as opening and as Raydium, Orca and Byreal: the pool's two, USDC, USDT and native SOL. */
    depositInputs: Object.freeze({ poolTokens: true, extra: SOLANA_DEPOSIT_EXTRA_INPUTS }),
    /** Add prepares at the fixed Jupiter slippage (`SLIPPAGE_BPS`). The panel does not offer a tolerance the adapter would reject. */
    addUi: Object.freeze({ fixedSwapSlippage: JUPITER_SWAP_SLIPPAGE_ROW }),
    /** DLMM charges a composition fee when a deposit changes the active bin's token mix (PM review of #289). */
    inRangeDepositPoolFee: "While the price is inside the range, the pool may charge its own composition fee on the part that goes into the bin at the current price. That fee goes to the pool, not to us.",
  }),
  capabilities: Object.freeze({
    open: SUPPORTED,
    /** PR6: add to an existing position (same input tokens and fee rule as opening). */
    deposit: SUPPORTED,
    /**
     * PR6: partial (remove a share; the unclaimed fees stay in the position) and full (remove all, claim, close, rent
     * back), to the pool's two tokens.
     */
    withdraw: Object.freeze({ supported: true, partial: true, partialLeavesFees: true }),
    /** v1 pays out the pool's two tokens only (no "withdraw to USDC"; PM 11/1). */
    withdrawOutputs: Object.freeze(["pool-tokens"] as const),
    /** PR6: claim accrued swap fees without changing liquidity (no fee). */
    claim: SUPPORTED,
    /** PR8: claim fees and deposit them back into the same range in one transaction (no swap, no fee). */
    compound: SUPPORTED,
    /** PR9: /app/plan from the Meteora daily fee APR series (datapi LP-share fees ÷ current TVL; module `poolDailyApr`). */
    plan: SUPPORTED,
    /** PR9: the Performance tab (adapter `performance`: the position's own history, current prices; no paid API). */
    performance: SUPPORTED,
    exitPreview: unsupported(NOT_YET),
    rangeDisplay: "price",
    manualAdd: false,
    signer: "solana-wallet",
  }),
  /** Explicit data: Plan / share-calc use this descriptor's fee/rent terms. */
  ui: Object.freeze({
    rangeApr: Object.freeze({ route: "protocol" as const, cacheScope: "protocol" as const, rwaListRoute: "pool" as const }),
    openUi: "registry", useDescriptorPlanTerms: true,
    /** datapi `current_price` includes the ScaledUiAmount multiplier. */
    listPriceIncludesScaledUi: true,
    /** datapi `tvl` is raw amount × per-share price (X3-7: e.g. NVDA/NVDAx ~$47 low on ~$39k). */
    tvlIncludesScaledUi: false,
    planOpenUnavailableReason: "Opening Meteora positions isn't available yet",
  }),
} satisfies DexDescriptor);
