import { isByrealMoneyOpsEnabled, isByrealPositionsEnabled } from "@/lib/protocol-flags";
import type { PublicPoolReads } from "../public-pool-read";
import type { DexModule } from "../registry";
import { byrealClmmDescriptor } from "./descriptor";

/** Read ops stay on when money ops are switched off, so a wallet can still see a position. */
export const BYREAL_READ_OPS: ReadonlySet<string> = new Set(["positions", "performance"]);

/** Generic route ops that move tokens. Claim is a zero-liquidity decrease; compound adds the claimed fees back. */
export const BYREAL_MONEY_OPS: ReadonlySet<string> = new Set([
  "quote-open", "open-ranges", "open", "quote-add", "add", "withdraw", "claim", "compound", "recovery",
]);

export const byrealClmmModule: DexModule = Object.freeze({
  descriptor: byrealClmmDescriptor,
  knownPool: async (poolId: string) => (await import("./range-apr.server")).isAllowlistedByrealPool(poolId),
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
  /** /api/pool-daily-apr: GeckoTerminal daily volume x the on-chain fee and LP share over TVL (stored per day where the store has it, today's TVL otherwise; module `daily-apr.server`). */
  poolDailyApr: async (poolId: string) => {
    if (!isByrealMoneyOpsEnabled()) return null;
    const { byrealPoolDailyApr } = await import("./daily-apr.server");
    return byrealPoolDailyApr(poolId, {
      storedTvl: async (...range) => (await import("@/lib/rwa-stored-tvl")).storedPoolTvl(...range),
      storedHistory: async (id, from, to) => {
        const { getRwaConfig } = await import("@/lib/config/rwa-env");
        if (!getRwaConfig().enabled) return [];
        const { getRwaStore } = await import("@/lib/rwa-store");
        const { points } = await getRwaStore().request({ op: "history", poolId: id, from, to });
        return points;
      },
    });
  },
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
  // Reclaim rent: this venue's empty positions and the instruction that closes one (lazy, like the adapter).
  emptyPositions: Object.freeze({
    findEmpty: async (input) => (await import("./reclaim.server")).findEmptyByrealPositions(input),
    closeInstruction: async (wallet, item) => (await import("./reclaim.server")).byrealCloseEmptyPosition(wallet, item),
  } satisfies NonNullable<DexModule["emptyPositions"]>),
  portfolioAccountKeys: async (ids) => (await import("./positions.server")).byrealPortfolioAccountKeys(ids),
  enabled: (op: string) => BYREAL_READ_OPS.has(op) || (BYREAL_MONEY_OPS.has(op) && isByrealMoneyOpsEnabled()),
});
