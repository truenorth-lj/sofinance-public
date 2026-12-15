import type { DexModule } from "../registry";
import { raydiumClmmDescriptor } from "./descriptor";

/**
 * Server registration of Raydium CLMM (E3). Lazy adapter so other routes do not bundle it.
 * `enabled` is always false: the generic `/api/dex/[dex]/[op]` route 404s for every Raydium
 * op, in every deploy target, without loading the adapter. Existing app/MCP transports
 * use the lazy full-build binding below. Listing stays on the inline `/app` wallet scan.
 */
export const raydiumClmmModule: DexModule = Object.freeze({
  descriptor: raydiumClmmDescriptor,
  readCronTokenIcons: async input => (await import("./cron-icons.server")).readRaydiumCronIcons(input),
  poolSource: Object.freeze({ order: 0, load: async () => (await import("@/lib/dex/raydium-clmm/pool-source")).raydiumPoolSource }),
  lpPlanReads: Object.freeze({
    observations: async (...args: Parameters<NonNullable<DexModule["lpPlanReads"]>["observations"]>) => (await import("./lp-observations.server")).readDecisionObservations(...args),
    exitPreview: async (...args: Parameters<NonNullable<DexModule["lpPlanReads"]>["exitPreview"]>) => (await import("./lp-exit-preview.server")).readRaydiumLpExitPreview(...args),
  }),
  discoverWallet: async (...args: Parameters<NonNullable<DexModule["discoverWallet"]>>) => (await import("./wallet-read.server")).discoverRaydiumWallet(...args),
  positionReads: Object.freeze({
    source: "raydium" as const, order: 2,
    enabled: () => true,
    matches: async () => true,
    performance: async (...args: Parameters<NonNullable<DexModule["positionReads"]>["performance"]>) => (await import("./position-reads.server")).readRaydiumPerformance(...args),
    range: async (positionMint: string) => (await import("./position-reads.server")).readRaydiumRange(positionMint),
  }),
  adapter: async () => (await import("./adapter.server")).createRaydiumClmmAdapter(),
  // Reclaim rent: this venue's empty positions and the instruction that closes one (lazy, like the adapter).
  emptyPositions: Object.freeze({
    findEmpty: async (input) => (await import("./reclaim.server")).findEmptyRaydiumPositions(input),
    closeInstruction: async (wallet, item) => (await import("./reclaim.server")).raydiumCloseEmptyPosition(wallet, item),
  } satisfies NonNullable<DexModule["emptyPositions"]>),
  buildAdd: async (command, options) => (await import("./build-add.server")).buildRaydiumAdd(command, options),
  buildWithdrawal: async (command, preview) => (await import("./build-withdraw.server")).buildRaydiumWithdrawal(command, preview),
  buildCompound: async command => (await import("./build-compound.server")).buildRaydiumCompound(command),
  buildCompoundRecovery: async command => (await import("./build-compound-recovery.server")).buildRaydiumCompoundRecovery(command),
  buildOpen: async (command, options) => (await import("./build-open.server")).buildRaydiumOpen(command, options),
  quoteOpen: async (command, profile) => (await import("./quote-open.server")).quoteRaydiumOpen(command, profile),
  validateSignedOpen: async (command, connection) => (await import("./validate-open.server")).validateRaydiumSignedOpen(command, connection),
  buildSolSwapStep: async command => (await import("./sol-swap-step.server")).buildRaydiumSolSwapStep(command),
  readSolSwapDelivery: async command => (await import("./sol-swap-step.server")).readRaydiumSolSwapDelivery(command),
  quoteAdd: async (command, context) => (await import("./quote-add.server")).quoteRaydiumAdd(command, context),
  readAddState: async command => (await import("./read-add-state.server")).readRaydiumAddState(command),
  validateSignedAdd: async (command, connection, profile) => (await import("./validate-add.server")).validateRaydiumSignedAdd(command, connection, profile),
  readCompoundState: async (command, connection) => (await import("./read-compound-state.server")).readRaydiumCompoundState(command, connection),
  confirmCompound: async (command, connection) => (await import("./confirm-compound.server")).confirmRaydiumCompound(command, connection),
  importCompoundReceipt: async (command, connection) => (await import("./import-compound.server")).importRaydiumCompoundReceipt(command, connection),
  verifyCompoundReceipt: async (command, connection) => (await import("./import-compound.server")).verifyRaydiumCompoundReceipt(command, connection),
  readCompoundRecoveryAccounts: async (command, connection) => (await import("./read-compound-recovery.server")).readRaydiumCompoundRecoveryAccounts(command, connection),
  validateSignedCompound: async (command, connection) => (await import("./validate-compound.server")).validateRaydiumSignedCompound(command, connection),
  readWithdrawalStatus: async command => (await import("./withdraw-status.server")).readRaydiumWithdrawalStatus(command),
  knownPool: async (poolId: string) => (await import("./listed-pools.server")).isListedRaydiumPool(poolId),
  enabled: () => false,
  portfolioAccountKeys: async (ids) => (await import("./portfolio-keys.server")).raydiumPortfolioAccountKeys(ids),
  preparePortfolio: async (input, signal, accounts) => (await import("./portfolio.server")).prepareRaydiumPortfolio(input, signal, accounts),
});
