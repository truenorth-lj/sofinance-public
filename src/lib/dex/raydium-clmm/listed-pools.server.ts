import "server-only";
import { getRwaConfig } from "@/lib/config/rwa-env";
import { isAllowlistedPoolId } from "@/lib/rwa-allowlist";
import { discoverRwaPairs } from "@/lib/rwa-pairs";
import { listedSolanaFeedKeys } from "@/lib/rwa-listed-feeds";
import { getRwaStore } from "@/lib/rwa-store";

/**
 * Raydium pools the app lists. The curated allowlist is three pools; the rest come from the published feed when the
 * store is on, or from one cached discovery (no RPC) when it is not. Repeat checks reuse that list.
 */
const FRESH_MS = 10 * 60 * 1000;
const RETRY_MS = 30_000;

let cache: { at: number; ids: ReadonlySet<string>; ttl: number } | null = null;
let inflight: Promise<ReadonlySet<string>> | null = null;

function remember(ids: Set<string>, complete: boolean): ReadonlySet<string> {
  cache = { at: Date.now(), ids, ttl: complete && ids.size > 0 ? FRESH_MS : RETRY_MS };
  return ids;
}

function listedIds(): Promise<ReadonlySet<string>> {
  if (cache && Date.now() - cache.at < cache.ttl) return Promise.resolve(cache.ids);
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      if (getRwaConfig().enabled) {
        const rows = await getRwaStore().request({ op: "activePools", feedKeys: listedSolanaFeedKeys() });
        const ids = new Set<string>();
        for (const { pair } of rows) {
          if (pair.protocol === "raydium-clmm" && !pair.blocked) ids.add(pair.poolAddress);
        }
        return remember(ids, true);
      }
      const found = await discoverRwaPairs({ connection: null, minTvl: 0 });
      const ids = new Set<string>();
      for (const pair of found.pairs) if (!pair.blocked) ids.add(pair.poolAddress);
      return remember(ids, ids.size > 0);
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

export function clearListedRaydiumPoolCache() {
  cache = null;
  inflight = null;
}

export async function isListedRaydiumPool(poolId: string): Promise<boolean> {
  if (isAllowlistedPoolId(poolId)) return true;
  return (await listedIds()).has(poolId);
}
