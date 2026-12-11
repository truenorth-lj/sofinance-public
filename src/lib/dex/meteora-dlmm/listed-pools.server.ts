import "server-only";
import { getRwaConfig } from "@/lib/config/rwa-env";
import { discoverMeteoraRwaPairs } from "@/lib/dex/meteora-dlmm/rwa-scan";
import { listedMeteoraPool } from "./pools.server";

/**
 * Meteora pools the app lists. The static allowlist and, when the store is on, the published feed come from
 * `listedMeteoraPool`. Without the store, one cached discovery (no RPC) is the list. Repeat checks reuse it.
 */
const FRESH_MS = 10 * 60 * 1000;
const RETRY_MS = 30_000;

let cache: { at: number; ids: ReadonlySet<string>; ttl: number } | null = null;
let inflight: Promise<ReadonlySet<string>> | null = null;

function listedIds(): Promise<ReadonlySet<string>> {
  if (cache && Date.now() - cache.at < cache.ttl) return Promise.resolve(cache.ids);
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const found = await discoverMeteoraRwaPairs({ connection: null, minTvl: 0 });
      const ids = new Set<string>();
      for (const pair of found.pairs) if (!pair.blocked) ids.add(pair.poolAddress);
      cache = { at: Date.now(), ids, ttl: ids.size > 0 ? FRESH_MS : RETRY_MS };
      return ids;
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

export function clearListedMeteoraPoolCache() {
  cache = null;
  inflight = null;
}

export async function isListedMeteoraPool(poolId: string): Promise<boolean> {
  if (await listedMeteoraPool(poolId)) return true;
  if (getRwaConfig().enabled) return false;
  return (await listedIds()).has(poolId);
}
