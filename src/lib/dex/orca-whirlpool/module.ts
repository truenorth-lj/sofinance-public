import type { PublicPoolReads } from "../public-pool-read";
import { isOrcaMoneyOpsEnabled, isOrcaPositionsEnabled, isOrcaDiscoveryEnabled } from "@/lib/protocol-flags";
import type { DexModule } from "../registry";
import type { SolanaFeedKey } from "@/lib/rwa-store-types";
import { orcaWhirlpoolDescriptor } from "./descriptor";

/** Generic `/api/dex/[dex]/[op]` ops Orca serves: the read-only positions list and the Performance tab. */
export const ORCA_READ_OPS: ReadonlySet<string> = new Set(["positions", "performance"]);
/**
 * Money ops, served only where `isOrcaMoneyOpsEnabled()` (production and development; preview 404s). `quote-add` is the
 * Add panel's pre-check: without it the route 404s and Add can never enable (Orca live test 12/01).
 */
export const ORCA_MONEY_OPS: ReadonlySet<string> = new Set(["quote-open", "open-ranges", "open", "quote-add", "add", "withdraw", "claim", "compound", "recovery"]);

/**
 * Server registration of Orca Whirlpool (LJ 2026-11-30: list the curated pools; open PR behind a code flag).
 * - Listing: the curated allowlist is published by the RWA cron as its own feed (`poolCron`, no own lane: its pools
 *   join the shared GeckoTerminal APR queue) and read through `poolSource`, like Meteora's feed. The live
 *   `/api/protocol-pools` path stays behind the production-off discovery flag.
 * - Positions: the generic route serves `ORCA_READ_OPS` everywhere and `ORCA_MONEY_OPS` (open, add, withdraw, claim,
 *   compound, recovery and their quote-add / quote-open checks) only where the code flag `ORCA_MONEY_OPS_ENABLED` is on; elsewhere they 404 without loading the adapter.
 */
export const orcaWhirlpoolModule: DexModule = Object.freeze({
  descriptor: orcaWhirlpoolDescriptor,
  poolCron: Object.freeze({
    // `FEED_KEY_ORCA` (a literal here so the registration stays free of the store schema; type-checked).
    feedKey: "orca-whirlpool-rwa-v1" satisfies SolanaFeedKey,
    publish: async input => (await import("./cron.server")).publishOrcaFeed(input.store, input.lease, input.fetcher, input.signal),
  } satisfies NonNullable<DexModule["poolCron"]>),
  poolSource: Object.freeze({ order: 2, load: async () => (await import("@/lib/dex/orca-whirlpool/pool-source")).orcaPoolSource }),
  publicPoolReads: Object.freeze({
    snapshotBacked: false, rangeAprUnavailableMessage: "Orca range APR unavailable",
    discovery: Object.freeze({ enabled: () => isOrcaDiscoveryEnabled(), read: async () => (await import("@/lib/dex/orca-whirlpool/pairs")).discoverOrcaPairs() }),
    rangeApr: Object.freeze({
      enabled: () => isOrcaDiscoveryEnabled(),
      read: async (poolId: string) => {
        const reader = await import("@/lib/dex/orca-whirlpool/range-apr");
        return reader.isAllowlistedOrcaPool(poolId) ? reader.fetchOrcaRangeApr(poolId) : null;
      },
    }),
  } satisfies PublicPoolReads),
  /** /api/pool-daily-apr: GeckoTerminal daily volume x Orca's fee and LP share over TVL (stored per day where the store has it; module `daily-apr.server`). */
  poolDailyApr: async (poolId: string) => {
    const { orcaPoolDailyApr } = await import("./daily-apr.server");
    return orcaPoolDailyApr(poolId, { storedTvl: async (...range) => (await import("@/lib/rwa-stored-tvl")).storedPoolTvl(...range) });
  },
  positionReads: Object.freeze({
    source: "orca" as const, order: 0, protocol: orcaWhirlpoolDescriptor.id,
    listing: Object.freeze({
      read: async (wallet: string) => (await import("./position-reads.server")).listOrcaWalletPositions(wallet),
      unavailableMessage: "Orca positions are unavailable right now.",
    }),
    enabled: isOrcaPositionsEnabled,
    matches: async (positionMint: string) => (await import("./position-reads.server")).matchesOrcaPosition(positionMint),
    performance: async (...args: Parameters<NonNullable<DexModule["positionReads"]>["performance"]>) => (await import("./position-reads.server")).readOrcaPerformance(...args),
    range: async (positionMint: string) => (await import("./position-reads.server")).readOrcaRange(positionMint),
  }),
  adapter: async () => (await import("./adapter.server")).createOrcaWhirlpoolAdapter(),
  // Reclaim rent: this venue's empty positions and the instruction that closes one (lazy, like the adapter).
  emptyPositions: Object.freeze({
    findEmpty: async (input) => (await import("./reclaim.server")).findEmptyOrcaPositions(input),
    closeInstruction: async (wallet, item) => (await import("./reclaim.server")).orcaCloseEmptyPosition(wallet, item),
  } satisfies NonNullable<DexModule["emptyPositions"]>),
  // Orca position NFT mint → its position PDA (derived, no RPC): the first account each Portfolio read fetches.
  portfolioAccountKeys: async (ids) => (await import("./position-reads.server")).orcaPortfolioAccountKeys(ids),
  knownPool: async (poolId: string) => (await import("@/lib/dex/orca-whirlpool/range-apr")).isAllowlistedOrcaPool(poolId),
  enabled: (op: string) => ORCA_READ_OPS.has(op) || (ORCA_MONEY_OPS.has(op) && isOrcaMoneyOpsEnabled()),
});
