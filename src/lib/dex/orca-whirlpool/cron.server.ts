import "@/lib/engine-host";
import "server-only";
import { discoverOrcaRwaPairs } from "@/lib/dex/orca-whirlpool/pairs";
import { FEED_KEY_ORCA, type Lease, type RwaStore } from "@/lib/rwa-store-types";
import type { PoolCronDiscoveryResult } from "../pool-cron";

/** Time the Orca read may take inside discovery (one Orca API request per allowlisted pool, then one RPC batch). */
const ORCA_SCAN_BUDGET_MS = 20_000;

/**
 * The curated Orca Whirlpool pools, published as the `orca-whirlpool-rwa-v1` generation after Raydium's. A failed
 * read throws before anything is written, so the feed keeps its last generation and the other feeds are untouched.
 */
export async function publishOrcaFeed(store: RwaStore, lease: Lease, fetcher: typeof fetch | undefined, signal: AbortSignal): Promise<PoolCronDiscoveryResult> {
  const result = await discoverOrcaRwaPairs({ sortBy: "estimatedFeeApr", fetcher, signal: AbortSignal.any([signal, AbortSignal.timeout(ORCA_SCAN_BUDGET_MS)]) });
  signal.throwIfAborted();
  const { discovery, ...rest } = result;
  if (!discovery) throw new Error("Discovery coverage metadata missing");
  await store.request({ op: "publishDiscovery", lease, data: { feedKey: FEED_KEY_ORCA, result: rest, ...discovery } });
  return { ...result.scanStats, published: result.pairs.length };
}
