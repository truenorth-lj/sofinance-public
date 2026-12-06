import "@/lib/engine-host";
import "server-only";
import { FEED_KEY_BYREAL, type Lease, type RwaStore } from "@/lib/rwa-store-types";
import type { PoolCronDiscoveryResult } from "../pool-cron";
import { discoverByrealRwaPairs } from "./pairs.server";

/** Time the Byreal read may take inside discovery (one RPC read and one GeckoTerminal request per allowlisted pool). */
const BYREAL_SCAN_BUDGET_MS = 20_000;

/**
 * The curated Byreal CLMM pools, published as the `byreal-clmm-rwa-v1` generation after Raydium's. A failed read throws
 * before anything is written, so the feed keeps its last generation and the other feeds are untouched.
 */
export async function publishByrealFeed(store: RwaStore, lease: Lease, fetcher: typeof fetch | undefined, signal: AbortSignal): Promise<PoolCronDiscoveryResult> {
  const result = await discoverByrealRwaPairs({ sortBy: "estimatedFeeApr", fetcher, signal: AbortSignal.any([signal, AbortSignal.timeout(BYREAL_SCAN_BUDGET_MS)]) });
  signal.throwIfAborted();
  const { discovery, ...rest } = result;
  if (!discovery) throw new Error("Discovery coverage metadata missing");
  await store.request({ op: "publishDiscovery", lease, data: { feedKey: FEED_KEY_BYREAL, result: rest, ...discovery } });
  return { ...result.scanStats, published: result.pairs.length };
}
