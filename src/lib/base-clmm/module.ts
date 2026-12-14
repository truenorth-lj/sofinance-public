import type { DexAdapter } from "@/lib/dex/adapter";
import type { DexModule } from "@/lib/dex/registry";
import type { DexDescriptor } from "@/lib/dex/types";
import type { BaseVenueId } from "@sofinance/engine/protocols/base-cl";
import { basePoolById, basePoolsFor } from "@sofinance/engine/protocols/base-cl";

const MONEY = new Set(["quote-open", "open-ranges", "open", "positions", "performance", "add", "quote-add", "withdraw", "claim", "compound"]);

/** Server registration shared by the three Base venues. */
export function baseClmmModule(descriptor: DexDescriptor, create: () => Promise<DexAdapter>): DexModule {
  const venue = descriptor.id as BaseVenueId;
  return Object.freeze({
    descriptor,
    adapter: create,
    enabled: (op: string) => MONEY.has(op),
    knownPool: async (poolId: string) => basePoolById(poolId)?.venue === venue,
    poolDailyApr: async (poolId: string) => (await import("./daily-apr")).basePoolDailyApr(venue, poolId),
    publicPoolReads: Object.freeze({
      snapshotBacked: false,
      rangeAprUnavailableMessage: "Range APR is not available for this pool yet.",
      discovery: Object.freeze({ enabled: () => true, read: async () => (await import("./listing")).basePairs(venue) }),
      rangeApr: Object.freeze({ enabled: () => true, read: async (poolId: string) => (await import("./range-apr")).baseRangeApr(venue, poolId) }),
    }),
    nativeAprRefresh: Object.freeze({
      enabled: () => true,
      prepare: async () => ({
        pools: basePoolsFor(venue).map((pool) => ({
          poolId: pool.poolId,
          refreshedAt: null,
          refresh: async () => (await import("./apr-refresh")).refreshBasePoolApr(pool),
        })),
        issues: [],
        stats: { fetched: 0, rolledForward: 0, reused: 0, deferred: 0, failedFetches: 0, stateRpcRequests: 0 },
      }),
    }),
  });
}
