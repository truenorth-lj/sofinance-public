import type { RwaPairRow } from "@/lib/rwa-pairs";
import type { Lease, RwaStore, SolanaFeedKey } from "@/lib/rwa-store-types";
import type { DexId } from "./types";
import type { ThrottleGate } from "@/lib/range-apr/throttle-gate";
import type { PoolCronDiscoveryResult } from "@/lib/pool-cron-types";
export type { PoolCronDiscoveryResult };

export type PoolCronPolicy = Readonly<{ poolsPerRun: number; poolTimeoutMs: number }>;
export type PoolCronDiscoveryInput = {
  store: RwaStore; lease: Lease; seedPairs: readonly RwaPairRow[]; fetcher: typeof fetch | undefined; signal: AbortSignal;
};
export type PoolCronLaneInput = {
  store: RwaStore; lease: Lease; fetcher: typeof fetch; clock: () => number; signal: AbortSignal;
  gate: ThrottleGate; jobDeadline: number; poolTimeoutMs?: number;
};
/** Native lane statistics preserve the existing cron wire fields and stop reasons. */
export type PoolCronLaneStats = { pools: number; selected: number; done: number; stoppedBy: "datapi-429" | "time" | null; failed: number };
export type PoolCronLaneResult = { processed: number; issues: string[]; stats: PoolCronLaneStats };
/**
 * A DEX's own discovery feed in the RWA cron. `publish` writes its generation (after Raydium's) under `feedKey`.
 * A module with its own APR lane (`policy` + `refresh`, e.g. Meteora's datapi lane) refreshes its pools there;
 * one without (`refresh` omitted) has its pools join the shared GeckoTerminal queue beside Raydium's.
 */
export type NativePoolCron = {
  feedKey: SolanaFeedKey;
  publish: (input: PoolCronDiscoveryInput) => Promise<PoolCronDiscoveryResult>;
} & ({ policy: PoolCronPolicy; refresh: (input: PoolCronLaneInput) => Promise<PoolCronLaneResult> } | { policy?: undefined; refresh?: undefined });

/** What the cron reads of each registered pool cron (registry order). */
export type PoolCronFeed = Readonly<{ id: DexId; displayName: string; feedKey: SolanaFeedKey; ownLane: boolean }>;
