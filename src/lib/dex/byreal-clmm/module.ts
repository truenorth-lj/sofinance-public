import { isByrealMoneyOpsEnabled, isByrealPositionsEnabled } from "@/lib/protocol-flags";
import type { PublicPoolReads } from "../public-pool-read";
import type { DexModule } from "../registry";
import type { SolanaFeedKey } from "@/lib/rwa-store-types";
import { byrealClmmDescriptor } from "./descriptor";

/** Read ops stay on when money ops are switched off, so a wallet can still see a position. */
export const BYREAL_READ_OPS: ReadonlySet<string> = new Set(["positions", "performance"]);

/** Generic route ops that move tokens. Claim is a zero-liquidity decrease; compound adds the claimed fees back. */
export const BYREAL_MONEY_OPS: ReadonlySet<string> = new Set([
  "quote-open", "open-ranges", "open", "quote-add", "add", "withdraw", "claim", "compound", "recovery",
]);

export const byrealClmmModule: DexModule = Object.freeze({
  descriptor: byrealClmmDescriptor,
  poolCron: Object.freeze({
    // `FEED_KEY_BYREAL` (a literal here so the registration stays free of the store schema; type-checked).
    feedKey: "byreal-clmm-rwa-v1" satisfies SolanaFeedKey,
    publish: async input => (await import("./cron.server")).publishByrealFeed(input.store, input.lease, input.fetcher, input.signal),
  } satisfies NonNullable<DexModule["poolCron"]>),
  poolSource: Object.freeze({ order: 3, load: async () => (await import("@/lib/pool-sources/byreal")).byrealPoolSource }),
  publicPoolReads: Object.freeze({
    snapshotBacked: false,
    rangeAprUnavailableMessage: "Byreal range APR is not available for this pool.",
    discovery: Object.freeze({
      enabled: () => isByrealMoneyOpsEnabled(),
      read: async () => (await import("./pairs.server")).discoverByrealPairs(),
    }),
    rangeApr: Object.freeze({
      enabled: () => isByrealMoneyOpsEnabled(),
      read: async (poolId: string) => {
        const reader = await import("./range-apr.server");
        return reader.isAllowlistedByrealPool(poolId) ? reader.fetchByrealRangeApr(poolId) : null;
      },
    }),
  } satisfies PublicPoolReads),
  /** /api/pool-daily-apr: GeckoTerminal daily volume x the on-chain fee and LP share over each day's stored TVL, else today's (modules `daily-apr.server`, `tvl.server`). */
  poolDailyApr: async (poolId: string) => (isByrealMoneyOpsEnabled() ? (await import("./daily-apr.server")).byrealPoolDailyApr(poolId, { storedTvl: (await import("./tvl.server")).storedByrealTvl }) : null),
  /** MCP list / range status / performance (and the generic wallet listing), read-only like Orca and Meteora; ordered after them. */
  positionReads: Object.freeze({
    source: "byreal" as const, order: 2, protocol: byrealClmmDescriptor.id,
    listing: Object.freeze({
      read: async (wallet: string) => (await import("./position-reads.server")).listByrealWalletPositions(wallet),
      unavailableMessage: "Byreal positions are unavailable right now.",
    }),
    enabled: isByrealPositionsEnabled,
    matches: async (positionMint: string) => (await import("./position-reads.server")).positionMintLooksLikeByreal(positionMint),
    performance: async (...args: Parameters<NonNullable<DexModule["positionReads"]>["performance"]>) => {
      const [positionMint, { wallet, maxSignatures, skipPricing }] = args;
      return (await import("./position-reads.server")).getByrealPositionPerformance(positionMint, { wallet, maxSignatures, skipPricing });
    },
    range: async (positionMint: string) => (await import("./position-reads.server")).readByrealRangeFacts(positionMint),
  }),
  adapter: async () => (await import("./adapter.server")).createByrealClmmAdapter(),
  portfolioAccountKeys: async (ids) => (await import("./positions.server")).byrealPortfolioAccountKeys(ids),
  enabled: (op: string) => BYREAL_READ_OPS.has(op) || (BYREAL_MONEY_OPS.has(op) && isByrealMoneyOpsEnabled()),
});
