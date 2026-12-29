/**
 * Shared DEX contract, client-safe types and pure data only (design: meteora-positions/DESIGN.md §1).
 *
 * Every DEX (Raydium CLMM, Meteora DLMM, Uniswap v4 on Robinhood Chain, Orca Whirlpool, …) implements the same
 * `DexDescriptor` (what the UI may know) and `DexAdapter` (server-side reads and transaction preparation, see
 * `adapter.ts`). UI, API routes, cron and MCP reach a DEX only through the registry (`registry.ts`); protocol
 * differences are expressed as `meta` and `capabilities`, never as `protocol === "…"` branches.
 *
 * Nothing here imports a DEX SDK or a protocol module, so this file is safe in client bundles.
 */
import type { RangeAprClientPolicy } from "./range-apr-client-policy";
import type { NativeEvmPoolPresentation } from "./pool-presentation";
import type { Capability, ChainId, SourceCapabilities, TokenRef, UnifiedPosition } from "@/lib/unified-positions/model";

/** The single canonical spelling of each DEX id (PM decision 8: "uniswap-v4-rhc", matching pool/feed/DB ids). */
export const DEX_IDS = ["raydium-clmm", "orca-whirlpool", "meteora-dlmm", "uniswap-v4-rhc", "byreal-clmm", "aerodrome-slipstream", "uniswap-v3-base", "uniswap-v4-base"] as const;
export type DexId = (typeof DEX_IDS)[number];

export function isDexId(value: unknown): value is DexId {
  return typeof value === "string" && (DEX_IDS as readonly string[]).includes(value);
}

/** Canonical id, or null when the spelling is unknown (legacy aliases are not accepted). */
export function normalizeDexId(value: string | null | undefined): DexId | null {
  return value && isDexId(value) ? value : null;
}

export type DexSigner = SourceCapabilities["signer"];
export type DexOp = "quoteOpen" | "open" | "add" | "withdraw" | "claim" | "compound";

/**
 * Platform-fee rule per operation. Declared as data so the policy is reviewable and contract-tested; the collecting
 * mechanism (Jupiter platformFee, a harvest transfer, a Uniswap UR takePortion) stays inside each adapter, behind the
 * shared fee-wallet guards. Rates are basis points.
 */
export type FeeRule =
  | { kind: "none" }
  /** Charged on the swapped input of a deposit leg (unswapped amounts are free). */
  | { kind: "swap-input-bps"; bps: number }
  /** Charged on a swap's output (e.g. withdraw to USDC). */
  | { kind: "swap-output-bps"; bps: number }
  /** Charged on harvested yield being compounded. */
  | { kind: "harvest-bps"; bps: number };
export type FeeOp = "open" | "add" | "compound" | "claim" | "withdrawPoolTokens" | "withdrawUsdc";
export type FeePolicy = Readonly<Record<FeeOp, FeeRule>>;

export const NO_FEE: FeeRule = Object.freeze({ kind: "none" });

/** Basis points a rule charges (0 for "none"). */
export function feeRuleBps(rule: FeeRule): number {
  return rule.kind === "none" ? 0 : rule.bps;
}

/** Solana rent the user sets aside; null on chains without rent (EVM). */
export type DexRentModel = {
  /** Whether a position's rent comes back on full withdraw. Amounts come from `OpenQuote.rent` (live rent rate). */
  refundableOnClose: boolean;
  /** Plain-English line shown before signing, e.g. "about 0.042 SOL, refunded when you fully withdraw". */
  disclosure: string;
  /**
   * Typical rent of one new position in SOL, for planning copy only (the Plan page's opening-cost note); real opens use
   * `OpenQuote.rent`. Omitted when there is no fixed typical figure.
   */
  planEstimateSol?: string;
};

/** Add-panel presentation. Omitted fields mean the panel hides that control. */
export type DexAddUi = {
  /**
   * User-adjustable add-liquidity price tolerance. Present only when the adapter's quote and prepare use this value
   * (Raydium's selected flow). Absent when the adapter rejects any limit other than `fixedSwapSlippage`.
   */
  priceTolerance?: {
    minPercent: number;
    maxPercent: number;
    stepPercent: number;
    defaultPercent: string;
    label: string;
    help: string;
  };
  /** Fixed swap slippage the preview states. The same row for every DEX that swaps through that limit. */
  fixedSwapSlippage?: { title: string; value: string };
};

/** Protocol facts the UI may need, as data, so no layer above the registry branches on a protocol id. */
export type DexMeta = {
  /** What a range is counted in: CLMM / Uniswap v4 / Whirlpool ticks, or DLMM bins. */
  rangeUnit: "tick" | "bin";
  /** Most ticks/bins one position may span in one open; null = no protocol cap. */
  maxRangeUnitsPerPosition: number | null;
  /**
   * The protocol's legal tick / bin id range (inclusive). The generic route refuses a `units` range outside it with 400
   * before any adapter work, so no route code needs to know which DEX counts in ticks or bins.
   */
  rangeUnitBounds: { min: number; max: number };
  /** How many signed steps an open takes (Raydium 1; Meteora setup + deposit; Uniswap v4 approve/permit/execute). */
  openSteps: { min: number; max: number };
  rent: DexRentModel | null;
  /** EVM token approval model; Solana DEXes use "none". */
  approvals: "none" | "erc20-permit2" | "erc20-position-manager";
  /** Chain the wallet should be on when this venue signs. Absent for Solana. */
  evmChainId?: 4663 | 8453;
  /**
   * Listed same-asset crypto pools on this venue are outside the Solana/RHC SEO set and may get
   * public `/pools/{slug}` pages. Absent means the venue does not add those pages.
   */
  listsPublicCryptoPools?: true;
  /** Who must co-sign a new position besides the wallet (Raydium NFT mint, Meteora position keypair). */
  positionCosigner: "none" | "ephemeral-keypair" | "nft-mint";
  /** Address comparison rule for this chain's token ids. */
  addressCase: "exact" | "lowercase";
  feePolicy: FeePolicy;
  /**
   * Share of a swap's gross fee the pool pays its LPs after the protocol's own cut (0–1), for planning. The Plan page
   * scales a fee APR window by it only when that window's data is not known to be net of the protocol fee
   * (`feesNetOfProtocol`, #551); net data is used as is. Omitted = the pool fee APR is already what LPs keep.
   */
  planLpFeeShare?: number;
  /**
   * Tokens an Add (deposit into an existing position) accepts: the pool's own two (`poolTokens`) plus any other token
   * the adapter swaps in (`extra`, e.g. USDC on Solana). Registry Add offers exactly these and dims every other
   * wallet token. Native SOL is offered only when `extra` lists it: a wrapped-SOL pool token does not imply it. Raydium Add uses the same closed set and dims every other wallet mint.
   */
  depositInputs: { poolTokens: boolean; extra: readonly TokenRef[] };
  /**
   * Same-asset strategy band in this venue's range units. Present for bin venues, so the open form does not
   * send CLMM ticks as bin ids. Tick venues leave this unset and use the tick band.
   */
  priceBandToUnits?: (input: {
    strategy: "market-centered" | "fair-centered" | "cover-both" | "historical-average";
    width: "micro" | "tight" | "standard" | "wide";
    marketPrice: number;
    fairPrice: number;
    step: number;
    decimalsA: number;
    decimalsB: number;
    /** Explicit coverage prices. Bin venues snap these and stay inside the position cap. */
    priceLower?: number;
    priceUpper?: number;
    centerPrice?: number;
  }) => { lower: number; upper: number; priceLower?: number; priceUpper?: number; /** Set when a position cap narrowed this band. */ capped?: boolean };
  /**
   * How the shared Add panel presents price movement. Data only: the panel never branches on a DEX id.
   * `priceTolerance` is present only when quote and prepare accept the user's value. `fixedSwapSlippage` is the
   * adapter's fixed swap limit (shown in the preview, and as a read-only Advanced setting when tolerance is absent).
   */
  addUi?: DexAddUi;
  /**
   * A fee the pool itself may take when tokens are added while the price is inside the range (not ours), as the plain
   * line the Compound panel shows before signing; omitted when the protocol has none.
   */
  inRangeDepositPoolFee?: string;
  /**
   * Fee lines the registry UI shows instead of the generic `feeLine` wording, per op, when this DEX charges exactly a
   * policy that already has shipped copy elsewhere (Orca uses Raydium's Solana copy, `src/lib/solana-fee-copy.ts`).
   * Omitted ops keep the generic line. Data only: the UI never branches on a DEX id.
   */
  feeCopy?: Readonly<Partial<Record<FeeOp, string>>>;
  /**
   * The same lines in zh-Hans. The registry UI prefers this when the locale is zh-Hans and falls back to the
   * generic Chinese fee line when an op is omitted.
   */
  feeCopyZh?: Readonly<Partial<Record<FeeOp, string>>>;
};

/** Unified-positions capabilities plus the two this contract adds. */
export type DexCapabilities = SourceCapabilities & {
  /** Opening a new position from the pools list / cards. */
  open: Capability;
  /** Claiming accrued fees without changing liquidity. */
  claim: Capability;
  /**
   * "Plan this pool" on the pools list: /app/plan for this DEX's pools (the daily fee APR series of
   * /api/pool-daily-apr, served through `DexModule.poolDailyApr`). Unsupported = the link is greyed with the reason.
   */
  plan: Capability;
};

/**
 * Which open shell the pools page / deep link uses. Data on `DexUi`, never a `protocol === "…"` at the call site.
 */
export type DexOpenUi = "registry" | "native-modal" | "rhc-dialog" | "evm-dialog" | "none";

/**
 * Client-safe UI record (Phase E, docs/refactor/phase-e-dex-registry.md §2.2).
 * Does not include `showHighestRange` or `nullFeeLabel` (those stay on `CHAIN_META`).
 * No invented `feePolicy`.
 */
export type DexUi = {
  /** Existing APR endpoint/cache and display policy; independent of server route admission. */
  rangeApr?: RangeAprClientPolicy;
  /** Existing native pool row/label/view policy; separate from activation and signing. */
  nativePoolPresentation?: NativeEvmPoolPresentation;
  /** Default pool for existing Open deep links; this hint does not enable an operation or route. */
  defaultOpenPoolId?: string;
  /** Which open shell the pools page / deep link uses. */
  openUi: DexOpenUi;
  /** Off-site venue URL, if any. */
  externalPoolUrl?: (poolAddress: string) => string;
  /**
   * When true, `/app/plan` and the share calculator use descriptor fee/rent terms.
   * When false, they keep `LEGACY_*` in `lp-plan-pool-terms.ts`.
   * Explicit data: true only on Meteora's `descriptor.ui`; unregistered venues are false.
   */
  useDescriptorPlanTerms: boolean;
  /** Existing Plan-page CTA restriction; independent of generic/native open capabilities and other pages. */
  planOpenUnavailableReason?: string;
  /** Plan link when this venue has no descriptor yet (Raydium). Ignored when `capabilities.plan` exists. */
  planFallback?: Capability;
  /**
   * When false, the positions UI does not fetch this DEX's positions or performance.
   * Omitted or true = fetch when the signer matches (Meteora today; the default must stay unchanged).
   */
  listPositions?: boolean;
  /**
   * When true, the list/API pool price already includes the ScaledUiAmount multiplier
   * (share-UI B per share-UI A). Convert back to raw before comparing to fair = multA/multB.
   * Omitted or false = the price is decimals-only raw (Raydium and the default).
   */
  listPriceIncludesScaledUi?: boolean;
  /**
   * False when the source's pool TVL values raw amounts at per-share prices (no ScaledUiAmount multiplier), so the
   * snapshot adds the missing part (`@sofinance/engine/valuation/pool-tvl`). Omitted or true = the TVL is used as
   * published (Raydium's API already includes the multiplier; so does Orca's `tvlUsdc`, checked on its live NVDAx/USDC
   * pool on 2026-11-22: within 0.07% of the per-raw-unit value, 0.24% above the per-share one).
   */
  tvlIncludesScaledUi?: boolean;
};

/** Existing native transports use their own contracts while the generic adapter rolls out. */
export type DexNativeCapabilities = {
  open: Capability;
  positions: SourceCapabilities;
};

/** UI-safe description of one DEX: the registry element the UI reads (extends the unified-positions source). */
export type DexDescriptor<N = unknown> = {
  id: DexId;
  chain: ChainId;
  displayName: string;
  meta: DexMeta;
  /** Capabilities implemented by the generic DexAdapter contract; never an HTTP activation flag. */
  capabilities: DexCapabilities;
  /** Optional native compatibility surface. Position UI and native prepare services share this exact record. */
  nativeCapabilities?: DexNativeCapabilities;
  /** Client-safe UI record. Present on registered venues that have shipped these flags (Meteora today). */
  ui?: DexUi;
  /** Per-position overrides, merged over `capabilities` by `capabilitiesFor` (same rule as unified positions). */
  positionCapabilities?(position: UnifiedPosition<N>): Partial<DexCapabilities>;
};
