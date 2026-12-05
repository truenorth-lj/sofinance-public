import type { PublicPoolReads } from "../public-pool-read";
import type { DexModule } from "../registry";
import { byrealClmmDescriptor } from "./descriptor";

/** Generic route ops Byreal serves. Claim and compound stay off: a decrease already pays accrued fees. */
export const BYREAL_OPS: ReadonlySet<string> = new Set([
  "positions", "quote-open", "open-ranges", "open", "quote-add", "add", "withdraw", "recovery",
]);

export const byrealClmmModule: DexModule = Object.freeze({
  descriptor: byrealClmmDescriptor,
  publicPoolReads: Object.freeze({
    snapshotBacked: false,
    rangeAprUnavailableMessage: "Byreal range APR is not available for this pool.",
    discovery: Object.freeze({
      enabled: () => true,
      read: async () => (await import("./pairs.server")).discoverByrealPairs(),
    }),
    rangeApr: Object.freeze({
      enabled: () => false,
      read: async () => null,
    }),
  } satisfies PublicPoolReads),
  adapter: async () => (await import("./adapter.server")).createByrealClmmAdapter(),
  portfolioAccountKeys: async (ids) => (await import("./positions.server")).byrealPortfolioAccountKeys(ids),
  enabled: (op: string) => BYREAL_OPS.has(op),
});
