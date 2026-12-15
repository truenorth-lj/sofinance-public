import type { ReadCronTokenIcons, InspectCronPools, CronIconInput } from "./cron-discovery";
import type { NativePoolCron, PoolCronFeed, PoolCronPolicy, PoolCronDiscoveryInput, PoolCronLaneInput, PoolCronLaneResult } from "./pool-cron";
import type { PoolDailyAprResult } from "@/lib/pool-daily-apr";
import type { PoolSource } from "@/lib/pool-sources/types";
import type { Lease, RwaStore } from "@/lib/rwa-store-types";
import type { Connection } from "@solana/web3.js";
import type { PortfolioInput, PortfolioReader } from "@/lib/portfolio/model";
import type { UnifiedPosition } from "@/lib/unified-positions/model";
import type { PublicPoolReads, PublicPoolReadPolicy } from "./public-pool-read";
import type { LpPlanReads } from "./lp-plan-read";
import type { NativeAprRefresh, NativeAprRunInput } from "./apr-refresh";
import type { DexAdapter } from "./adapter";
import type { NativeEvmPositionReads, EvmPositionReadPolicy } from "./evm-position-read";
import type { NativeEvmLiquidity } from "./evm-liquidity";
import type { BuildAdd } from "./add-prepare";
import type { ValidateSignedAdd } from "./add-submit";
import type { ValidateSignedOpen } from "./open-submit";
import type { ValidateSignedCompound } from "./compound-submit";
import type { QuoteAdd, ReadAddState } from "./selected-read";
import type { NativePositionReader, RegisteredPositionReader } from "./position-read";
import type { DiscoverNativeWallet, NativeWalletListing } from "./wallet-read";
import type { BuildWithdrawal } from "./withdraw-prepare";
import type { ReadWithdrawalStatus } from "./withdraw-status";
import type { BuildCompound, BuildCompoundRecovery } from "./compound-prepare";
import type { ReadCompoundState, ConfirmCompound, ImportCompoundReceipt, VerifyCompoundReceipt, ReadCompoundRecoveryAccounts } from "./compound-read";
import type { BuildOpen, QuoteOpen } from "./open-prepare";
import type { BuildSolSwapStep, ReadSolSwapDelivery } from "./sol-swap-step";
import { feePolicyProblems } from "./fees";
import { normalizeDexId, type DexCapabilities, type DexDescriptor, type DexId } from "./types";
import { createDexModuleLookup } from "./registry-lookup";
import { buildRoutingRegistry } from "./registry-routing";
import { buildCronRegistry } from "./registry-cron";
import { buildPoolReadRegistry } from "./registry-pool-reads";
import { buildPositionReadRegistry } from "./registry-position-reads";
import { buildPortfolioRegistry } from "./registry-portfolio";
import { buildEvmRegistry } from "./registry-evm";
import { buildOpenRegistry } from "./registry-open";
import { buildAddRegistry } from "./registry-add";
import { buildCompoundRegistry } from "./registry-compound";
import { buildWithdrawRegistry } from "./registry-withdraw";
import { buildReclaimRegistry } from "./registry-reclaim";
import type { EmptyPositionsInput, EmptyPositionsResult, NativeEmptyPositions } from "./reclaim-types";

/** One DEX as registered server-side: its descriptor, a lazy adapter (keeps SDKs out of other routes), its pool scan. */
export type DexModule = {
  descriptor: DexDescriptor;
  nativeAprRefresh?: NativeAprRefresh;
  poolCron?: NativePoolCron;
  readCronTokenIcons?: ReadCronTokenIcons;
  inspectCronPools?: InspectCronPools;
  lpPlanReads?: LpPlanReads;
  publicPoolReads?: PublicPoolReads;
  /** Existing native EVM validation/builds; independent of generic HTTP capabilities. */
  evmLiquidity?: NativeEvmLiquidity;
  evmPositionReads?: NativeEvmPositionReads;
  /** Legacy native position-read policy; distinct from generic adapter/HTTP capabilities. */
  positionReads?: NativePositionReader;
  discoverWallet?: DiscoverNativeWallet;
  adapter?: () => Promise<DexAdapter>;
  /** Reclaim rent: this venue's empty positions and the instruction that closes one. */
  emptyPositions?: NativeEmptyPositions;
  /** Full add simulation for existing transports; independent of generic HTTP rollout. */
  buildAdd?: BuildAdd;
  /** Checks an already-signed native add; independent of new-operation rollout. */
  validateSignedAdd?: ValidateSignedAdd;
  /** Existing native quote/state DTOs; independent of the generic adapter's read contracts. */
  quoteAdd?: QuoteAdd;
  readAddState?: ReadAddState;
  /** Existing withdrawal transports, including signed recovery; independent of generic HTTP rollout. */
  buildWithdrawal?: BuildWithdrawal;
  readWithdrawalStatus?: ReadWithdrawalStatus;
  buildCompound?: BuildCompound;
  buildCompoundRecovery?: BuildCompoundRecovery;
  /** Checks an already-signed native compound; independent of new-operation rollout. */
  validateSignedCompound?: ValidateSignedCompound;
  /** Readback and historical recovery stay available independently of new compound preparation. */
  readCompoundState?: ReadCompoundState;
  confirmCompound?: ConfirmCompound;
  importCompoundReceipt?: ImportCompoundReceipt;
  verifyCompoundReceipt?: VerifyCompoundReceipt;
  readCompoundRecoveryAccounts?: ReadCompoundRecoveryAccounts;
  buildOpen?: BuildOpen;
  quoteOpen?: QuoteOpen;
  /** Checks an already-signed native open; independent of new-operation rollout. */
  validateSignedOpen?: ValidateSignedOpen;
  buildSolSwapStep?: BuildSolSwapStep;
  readSolSwapDelivery?: ReadSolSwapDelivery;
  /** Compact Portfolio reader; a dedicated binding does not enable generic trading routes. */
  preparePortfolio?: (input: PortfolioInput, signal: AbortSignal, accounts?: Connection) => Promise<PortfolioReader>;
  /**
   * Generic Portfolio reader only: warms the request's shared account batch (`accounts`) with every account its
   * position reads will need, so all positions share a few getMultipleAccounts waves. Best effort; lazy like the adapter.
   */
  prefetchPortfolioAccounts?: (nativeIds: readonly string[], accounts: Connection) => Promise<void>;
  /**
   * The first account each position read fetches (derived addresses only, no RPC). The Portfolio reads every DEX's
   * first round in one shared getMultipleAccounts before any reader's lazy import, so later reads hit the batch cache.
   */
  portfolioAccountKeys?: (nativeIds: readonly string[]) => Promise<string[]>;
  /** Independent of generic HTTP enablement; load only when the cron requests a source. */
  poolSource?: { order: number; load: () => Promise<PoolSource> };
  /**
   * Daily fee APR series for one of this DEX's pools (same shape as the Raydium series of /api/pool-daily-apr), or
   * null when the pool is not this DEX's. Lazy, like the adapter.
   */
  poolDailyApr?: (poolId: string) => Promise<PoolDailyAprResult | null>;
  /**
   * Saves today's (UTC) TVL for this DEX's listed pools, for DEXes whose upstream keeps no TVL history. Called by the APR
   * refresh (cron); must be idempotent within a UTC day (a saved day is never overwritten). Lazy, like the adapter.
   */
  recordDailyTvl?: (input: DailyTvlRecordInput) => Promise<DailyTvlRecord>;
  /**
   * When provided and it returns false, the generic `/api/dex/[dex]/[op]` route 404s without loading the adapter
   * (no I/O). Omitted = the module is served (Meteora and any current module stay unchanged). The hook is data on the
   * module: the route never names a DEX id.
   */
  /**
   * True when this DEX lists the pool. Allowlists cover the curated pools; Raydium and Meteora also accept a pool
   * their scan lists, from a cache, so the hourly-close route does not fan out an RPC per request.
   * The route 404s when every module returns false. The route never names a DEX id.
   */
  knownPool?: (poolId: string) => Promise<boolean>;
  enabled?: (op: string) => boolean;
  /**
   * When provided and it returns true, the generic `/api/dex/[dex]/[op]` route answers 429 with Retry-After 60
   * without loading the adapter (no I/O). Omitted = the route does not apply this extra limit. The hook is data
   * on the module: the route never names a DEX id.
   */
  rateLimited?: (op: string, request: Request) => boolean;
};

/** What the APR refresh hands a DEX's daily TVL record: the store under the job's lease, and the job's fetch/clock/abort. */
export type DailyTvlRecordInput = {
  store: RwaStore; lease: Lease; fetcher: typeof fetch; clock: () => number; signal: AbortSignal;
};
export type DailyTvlStats = {
  date: string; pools: number; alreadySaved: number; saved: number; failed: number;
  /** Set when the upstream rate-limited the run and it stopped early (the rest are retried next run). */
  stoppedBy?: "429";
  /** Saved rows whose source TVL leaves out the multiplier but could not be corrected (kept as published; X3-7). */
  scaledUiUnverified?: number;
};
export type DailyTvlRecord = { stats: DailyTvlStats; issues: string[] };

/** Client-safe lookups over descriptors only. */
type DexDescriptorRegistry = {
  readonly descriptors: readonly DexDescriptor[];
  /** Accepts canonical ids and one-release legacy aliases. */
  descriptorFor(id: string): DexDescriptor | null;
  /** Merged capabilities for a position: its DEX's, with that position's overrides on top; null for an unknown DEX. */
  capabilitiesFor(position: UnifiedPosition): DexCapabilities | null;
};

export type DexRegistry = DexDescriptorRegistry & {
  /** Reclaim rent: every venue's empty positions for a wallet (a venue that fails marks the result incomplete). */
  findEmptyPositions(input: EmptyPositionsInput): Promise<EmptyPositionsResult>;
  /** The instruction that closes one empty position of a venue that listed it. */
  closeEmptyPosition(wallet: import("@solana/web3.js").PublicKey, item: import("@/lib/reclaim-rent/model").ReclaimPositionItem): Promise<import("@solana/web3.js").TransactionInstruction>;
  readCronTokenIcons(id: string, input: CronIconInput): ReturnType<ReadCronTokenIcons>;
  inspectCronPools(id: string, ...args: Parameters<InspectCronPools>): ReturnType<InspectCronPools>;
  /** Every module's pool cron feed, registry order (the cron publishes each after Raydium's feed). */
  poolCronFeeds(): readonly PoolCronFeed[];
  poolCronPolicyFor(id: string): PoolCronPolicy;
  publishPoolCron(id: string, input: PoolCronDiscoveryInput): ReturnType<NativePoolCron["publish"]>;
  refreshPoolCron(id: string, input: PoolCronLaneInput): Promise<PoolCronLaneResult>;
  prepareNativeAprRun(id: string, input: NativeAprRunInput): Promise<Awaited<ReturnType<NativeAprRefresh["prepare"]>> | null>;
  readLpObservations(id: string, ...args: Parameters<LpPlanReads["observations"]>): ReturnType<LpPlanReads["observations"]>;
  readLpExitPreview(id: string, ...args: Parameters<LpPlanReads["exitPreview"]>): ReturnType<LpPlanReads["exitPreview"]>;
  protocolPoolReadPolicyFor(id: string): PublicPoolReadPolicy | null;
  /** DEX ids whose public pool discovery is switched on, in registry order. */
  enabledPublicPoolDiscoveries(): readonly DexId[];
  readProtocolPools(id: string): Promise<Awaited<ReturnType<PublicPoolReads["discovery"]["read"]>> | null>;
  readProtocolRangeApr(id: string, poolId: string): ReturnType<PublicPoolReads["rangeApr"]["read"]>;
  evmPositionReadPolicyFor(id: string): EvmPositionReadPolicy;
  readEvmPositions(id: string, wallet: `0x${string}`, options?: { fresh?: boolean }): ReturnType<NativeEvmPositionReads["scan"]>;
  readEvmPositionValues(id: string, ids: bigint[]): ReturnType<NativeEvmPositionReads["values"]>;
  evmLiquiditySchemasFor(id: string): NativeEvmLiquidity["schemas"];
  runEvmOpen(id: string, command: Parameters<NativeEvmLiquidity["open"]>[0]): ReturnType<NativeEvmLiquidity["open"]>;
  runEvmExit(id: string, command: Parameters<NativeEvmLiquidity["exit"]>[0]): ReturnType<NativeEvmLiquidity["exit"]>;
  adapterFor(id: string): Promise<DexAdapter | null>;
  nativePositionReaders(): readonly RegisteredPositionReader[];
  discoverNativeWallet(id: string, ...args: Parameters<DiscoverNativeWallet>): ReturnType<DiscoverNativeWallet>;
  listNativePositionRows(id: string, ...args: Parameters<NativeWalletListing["read"]>): ReturnType<NativeWalletListing["read"]>;
  readPositionPerformance(id: string, ...args: Parameters<NativePositionReader["performance"]>): ReturnType<NativePositionReader["performance"]>;
  readPositionRange(id: string, ...args: Parameters<NativePositionReader["range"]>): ReturnType<NativePositionReader["range"]>;
  buildAdd(id: string, ...args: Parameters<BuildAdd>): ReturnType<BuildAdd>;
  validateSignedAdd(id: string, ...args: Parameters<ValidateSignedAdd>): ReturnType<ValidateSignedAdd>;
  quoteAdd(id: string, ...args: Parameters<QuoteAdd>): ReturnType<QuoteAdd>;
  readAddState(id: string, ...args: Parameters<ReadAddState>): ReturnType<ReadAddState>;
  buildWithdrawal(id: string, ...args: Parameters<BuildWithdrawal>): ReturnType<BuildWithdrawal>;
  readWithdrawalStatus(id: string, ...args: Parameters<ReadWithdrawalStatus>): ReturnType<ReadWithdrawalStatus>;
  buildCompound(id: string, ...args: Parameters<BuildCompound>): ReturnType<BuildCompound>;
  buildCompoundRecovery(id: string, ...args: Parameters<BuildCompoundRecovery>): ReturnType<BuildCompoundRecovery>;
  readCompoundState(id: string, ...args: Parameters<ReadCompoundState>): ReturnType<ReadCompoundState>;
  confirmCompound(id: string, ...args: Parameters<ConfirmCompound>): ReturnType<ConfirmCompound>;
  importCompoundReceipt(id: string, ...args: Parameters<ImportCompoundReceipt>): ReturnType<ImportCompoundReceipt>;
  validateSignedCompound(id: string, ...args: Parameters<ValidateSignedCompound>): ReturnType<ValidateSignedCompound>;
  verifyCompoundReceipt(id: string, ...args: Parameters<VerifyCompoundReceipt>): ReturnType<VerifyCompoundReceipt>;
  readCompoundRecoveryAccounts(id: string, ...args: Parameters<ReadCompoundRecoveryAccounts>): ReturnType<ReadCompoundRecoveryAccounts>;
  buildOpen(id: string, ...args: Parameters<BuildOpen>): ReturnType<BuildOpen>;
  quoteOpen(id: string, ...args: Parameters<QuoteOpen>): ReturnType<QuoteOpen>;
  validateSignedOpen(id: string, ...args: Parameters<ValidateSignedOpen>): ReturnType<ValidateSignedOpen>;
  buildSolSwapStep(id: string, ...args: Parameters<BuildSolSwapStep>): ReturnType<BuildSolSwapStep>;
  readSolSwapDelivery(id: string, ...args: Parameters<ReadSolSwapDelivery>): ReturnType<ReadSolSwapDelivery>;
  preparePortfolio(id: string, input: PortfolioInput, signal: AbortSignal, accounts?: Connection): Promise<PortfolioReader | null>;
  /** First-round account addresses for these positions of one DEX ([] when it has none to share). */
  portfolioAccountKeys(id: string, nativeIds: readonly string[]): Promise<string[]>;
  /**
   * True only when this id is a registered module whose `enabled(op)` hook returned false.
   * Unknown ids and modules with no hook are not disabled, so the route can still resolve a
   * missing adapter (or a test double) the same way as before. The generic route 404s when
   * this is true, without calling `adapterFor`.
   */
  isDisabled(id: string, op: string): boolean;
  /**
   * True only when this id is a registered module whose `rateLimited(op, request)` hook returned true.
   * The generic route 429s when this is true, without calling `adapterFor`.
   */
  isRateLimited(id: string, op: string, request: Request): boolean;
  /** True when any registered module lists this pool id. */
  isKnownPool(poolId: string): Promise<boolean>;
  poolSources(): Promise<readonly PoolSource[]>;
  poolSourceFor(id: string): Promise<PoolSource | null>;
  /**
   * The daily fee APR series from the registered DEX that lists this pool; null when none does (the caller keeps its
   * existing Raydium path for those pools).
   */
  poolDailyApr(poolId: string): Promise<PoolDailyAprResult | null>;
  /**
   * Runs every registered DEX's daily TVL record. A DEX that throws is listed in `failures` (raw error: the caller
   * sanitizes it for its own output); the others still run. Never throws.
   */
  recordDailyTvl(input: DailyTvlRecordInput): Promise<{
    stats: Partial<Record<DexId, DailyTvlStats>>; issues: string[]; failures: { dex: DexId; displayName: string; error: unknown }[];
  }>;
};

/** Problems with a set of descriptors (duplicate ids, an invalid fee policy, impossible open-step bounds). */
export function dexDescriptorProblems(descriptors: readonly DexDescriptor[]): string[] {
  const problems: string[] = [];
  const seen = new Set<DexId>();
  for (const descriptor of descriptors) {
    if (seen.has(descriptor.id)) problems.push(`${descriptor.id}: registered twice`);
    seen.add(descriptor.id);
    for (const problem of feePolicyProblems(descriptor.meta.feePolicy)) problems.push(`${descriptor.id}: ${problem}`);
    const { min, max } = descriptor.meta.openSteps;
    if (!(Number.isInteger(min) && Number.isInteger(max) && min >= 1 && max >= min)) problems.push(`${descriptor.id}: openSteps must be 1 <= min <= max`);
  }
  return problems;
}

function dexModuleProblems(modules: readonly DexModule[]): string[] {
  const problems = dexDescriptorProblems(modules.map((entry) => entry.descriptor));
  for (const { descriptor, poolSource } of modules) {
    if (poolSource && !Number.isFinite(poolSource.order)) problems.push(`${descriptor.id}: pool source order must be finite`);
  }
  return problems;
}

export function createDexDescriptorRegistry(descriptors: readonly DexDescriptor[]): DexDescriptorRegistry {
  const problems = dexDescriptorProblems(descriptors);
  if (problems.length) throw new Error(`Invalid DEX registry: ${problems.join("; ")}`);
  const byId = new Map<DexId, DexDescriptor>(descriptors.map((descriptor) => [descriptor.id, descriptor]));
  const descriptorFor = (id: string) => {
    const canonical = normalizeDexId(id);
    return canonical ? byId.get(canonical) ?? null : null;
  };
  return Object.freeze({
    descriptors: Object.freeze([...descriptors]),
    descriptorFor,
    capabilitiesFor(position: UnifiedPosition) {
      const descriptor = descriptorFor(position.source);
      if (!descriptor) return null;
      const override = descriptor.positionCapabilities?.(position);
      return override && Object.keys(override).length ? { ...descriptor.capabilities, ...override } : descriptor.capabilities;
    },
  });
}

/**
 * The server registry: descriptor lookups plus one builder per capability group. Each builder owns its slice of
 * `DexRegistry` (see the `registry-*.ts` files); this function only validates the modules and composes them.
 */
export function createDexRegistry(modules: readonly DexModule[]): DexRegistry {
  const problems = dexModuleProblems(modules);
  if (problems.length) throw new Error(`Invalid DEX registry: ${problems.join("; ")}`);
  const lookups = createDexDescriptorRegistry(modules.map((entry) => entry.descriptor));
  const lookup = createDexModuleLookup(modules);
  return Object.freeze({
    ...lookups,
    ...buildRoutingRegistry(lookup),
    ...buildCronRegistry(lookup),
    ...buildPoolReadRegistry(lookup),
    ...buildPositionReadRegistry(lookup),
    ...buildPortfolioRegistry(lookup),
    ...buildEvmRegistry(lookup),
    ...buildOpenRegistry(lookup),
    ...buildAddRegistry(lookup),
    ...buildCompoundRegistry(lookup),
    ...buildWithdrawRegistry(lookup),
    ...buildReclaimRegistry(lookup),
  });
}
