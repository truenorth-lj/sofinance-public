import { NOT_AVAILABLE_MESSAGE, SUPPORTED, unsupported } from "@/lib/unified-positions/model";
import { isOrcaMoneyOpsEnabled } from "@/lib/protocol-flags";
import { JUPITER_SWAP_SLIPPAGE_ROW } from "../add-ui";
import { SOLANA_DEPOSIT_EXTRA_INPUTS } from "../deposit-inputs";
import { SOLANA_SWAP_FEE_BPS, SOLANA_SWAP_FEE_POLICY } from "../fees";
import { conversionFeeLine, solanaDepositFeeHelp } from "../../solana-fee-copy";
import type { DexDescriptor, FeePolicy } from "../types";

/**
 * Orca Whirlpool, client-safe. Pure data: no SDK, no engine I/O, no server code.
 *
 * Phase 2 (open PR): open (2 steps, Meteora shape), add, withdraw (pool tokens), claim and compound on the curated
 * pools. Fee rates live only here; the adapter reads them through `bpsFeeStrategy`.
 *
 * LJ 2026-11-30 17:00 (Asia/Taipei): Orca charges exactly Raydium's policy (`SOLANA_SWAP_FEE_POLICY`, the same object):
 * 10 bps only on the swapped legs of open / add / compound, withdrawing to USDC 10 bps on each converted leg, claim and
 * withdrawing the original tokens free. Every fee is taken inside the Jupiter swap (platformFeeBps into the fee wallet's
 * pre-existing ATA), never as a transfer. Withdraw offers the pool tokens only today, so the USDC rule has no Orca path yet.
 */
export const ORCA_WHIRLPOOL_FEE_POLICY: FeePolicy = SOLANA_SWAP_FEE_POLICY;

/** Raydium's shipped Solana fee copy for the same policy, so Orca's panels say exactly what Raydium's do. */
const ORCA_FEE_COPY = Object.freeze({
  open: solanaDepositFeeHelp(SOLANA_SWAP_FEE_BPS),
  add: solanaDepositFeeHelp(SOLANA_SWAP_FEE_BPS),
  withdrawUsdc: conversionFeeLine(SOLANA_SWAP_FEE_BPS),
});

const NOT_YET = NOT_AVAILABLE_MESSAGE;

/** Copied as data so this file stays client-safe and shared DEX files can name the venue from simulation logs. */
export const ORCA_WHIRLPOOL_PROGRAM_ID = "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc";

/**
 * The descriptor with money ops on (`moneyOps`) or read-only. The app uses `isOrcaMoneyOpsEnabled()` (on in production
 * and development, off in preview); tests build either variant explicitly.
 */
export function orcaWhirlpoolDescriptorFor(moneyOps: boolean): DexDescriptor {
  const on = (value: typeof SUPPORTED) => (moneyOps ? value : unsupported(NOT_YET));
  return Object.freeze({
    id: "orca-whirlpool",
    chain: "solana",
    displayName: "Orca",
    meta: Object.freeze({
      rangeUnit: "tick" as const,
      /** No protocol cap analogous to DLMM's 70-bin account; the legal tick range is the bound. */
      maxRangeUnitsPerPosition: null,
      /** In-repo Whirlpool tick bounds (`ORCA_MIN_TICK` / `ORCA_MAX_TICK` in packages/engine). Copied as data so this file stays client-safe. */
      rangeUnitBounds: Object.freeze({ min: -443_636, max: 443_636 }),
      /** 1/2 setup (pool-token ATAs + position NFT), 2/2 deposit (swap legs + increase liquidity). */
      openSteps: moneyOps ? Object.freeze({ min: 2, max: 2 }) : Object.freeze({ min: 1, max: 1 }),
      rent: !moneyOps ? null : Object.freeze({
        refundableOnClose: true,
        /** Position (216 B) + NFT mint (202 B) + NFT account (170 B) as funded on mainnet (checked 2026-11-30 by simulation): 3,953,280 + 1,676,400 + 1,513,840 = 7,143,520 lamports. Quotes use `orcaPositionRent`. */
        disclosure: "Opening sets aside about 0.0071 SOL as position rent. You get it back when you fully withdraw.",
        /** Plan / Calculate state the same rent (not subtracted: it is refunded on a full withdraw). */
        planEstimateSol: "0.0071",
      }),
      /** Orca keeps 13% of each swap fee (protocolFeeRate 1300 on every curated pool, from Orca's API): LPs keep 87%. Plan scales a gross fee window by it. */
      planLpFeeShare: 0.87,
      approvals: "none" as const,
      /** The position NFT mint is a fresh keypair the browser creates and signs with (never sent to the server). */
      positionCosigner: moneyOps ? "nft-mint" as const : "none" as const,
      addressCase: "exact" as const,
      /** The same policy read-only or not; read-only has no money op, so nothing can charge it until LJ turns ops on. */
      feePolicy: ORCA_WHIRLPOOL_FEE_POLICY,
      feeCopy: ORCA_FEE_COPY,
      /** Same inputs as opening and as Raydium, Meteora and Byreal: the pool's two, USDC, USDT and native SOL. */
      depositInputs: moneyOps
        ? Object.freeze({ poolTokens: true, extra: SOLANA_DEPOSIT_EXTRA_INPUTS })
        : Object.freeze({ poolTokens: true, extra: Object.freeze([]) }),
      /** Add prepares at the fixed Jupiter slippage. Read-only hides the control because money ops are off. */
      ...(moneyOps ? { addUi: Object.freeze({ fixedSwapSlippage: JUPITER_SWAP_SLIPPAGE_ROW }) } : {}),
    }),
    capabilities: Object.freeze({
      open: on(SUPPORTED),
      deposit: on(SUPPORTED),
      /** Partial (decrease; unclaimed fees stay in the position) and full (decrease all, collect fees, close, rent back). */
      withdraw: moneyOps ? Object.freeze({ supported: true as const, partial: true, partialLeavesFees: true }) : Object.freeze({ supported: false as const, reason: NOT_YET }),
      withdrawOutputs: moneyOps ? Object.freeze(["pool-tokens"] as const) : Object.freeze([] as const),
      claim: on(SUPPORTED),
      /** Claim, swap the lopsided part of the fees (fee rule `compound`), increase liquidity: one transaction. */
      compound: on(SUPPORTED),
      /** /app/plan and the Calculate dialog: the daily fee APR series from GeckoTerminal volume and Orca's fee (module `poolDailyApr`). */
      plan: on(SUPPORTED),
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
      openUi: moneyOps ? "registry" as const : "none" as const,
      /** With money ops on, Plan / Calculate use this descriptor's fee policy and rent, not the legacy ~1% open cost. */
      useDescriptorPlanTerms: moneyOps,
      /** Read-only: Plan never offers the (Raydium) Create link for Orca while opening is off (#573). */
      ...(moneyOps ? {} : { planOpenUnavailableReason: "Opening Orca positions isn't available yet" }),
    }),
  } satisfies DexDescriptor);
}

export const orcaWhirlpoolDescriptor: DexDescriptor = orcaWhirlpoolDescriptorFor(isOrcaMoneyOpsEnabled());
