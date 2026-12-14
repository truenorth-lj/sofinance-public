import "@/lib/engine-host";
import "server-only";

import {
  refreshRwaSnapshots as refreshRwaSnapshotsJob,
  refreshBaseAprOnly as refreshBaseAprOnlyJob,
  runJob as runJobImpl,
  refreshTokenIcons as refreshTokenIconsImpl,
} from "./rwa-refresh/job";
import {
  APR_SAVE_RESERVE_MS as aprSaveReserveMs,
  APR_POOL_MAX_MS as aprPoolMaxMs,
  APR_QUEUE_FIXED_MS as aprQueueFixedMs,
  APR_POOLS_PER_RUN as aprPoolsPerRun,
  degradedIsSystemic as degradedIsSystemicImpl,
  activePoolRefreshedAt as activePoolRefreshedAtImpl,
  orderAprQueue as orderAprQueueImpl,
} from "./rwa-refresh/apr-queue";
import { poolCronPolicyFor } from "./dex";
import { refreshProfile as refreshProfileImpl } from "./rwa-refresh/solana-pool";

const meteoraCronPolicy = poolCronPolicyFor("meteora-dlmm");

export const APR_SAVE_RESERVE_MS = aprSaveReserveMs;
export const APR_POOL_MAX_MS = aprPoolMaxMs;
export const APR_QUEUE_FIXED_MS = aprQueueFixedMs;
export const APR_POOLS_PER_RUN = aprPoolsPerRun;
export const METEORA_APR_POOLS_PER_RUN = meteoraCronPolicy.poolsPerRun;
export const METEORA_APR_POOL_TIMEOUT_MS = meteoraCronPolicy.poolTimeoutMs;

export async function refreshRwaSnapshots(...args: Parameters<typeof refreshRwaSnapshotsJob>) {
  return refreshRwaSnapshotsJob(...args);
}
export async function refreshBaseAprOnly(...args: Parameters<typeof refreshBaseAprOnlyJob>) {
  return refreshBaseAprOnlyJob(...args);
}
export async function runJob(...args: Parameters<typeof runJobImpl>) {
  return runJobImpl(...args);
}
export async function refreshTokenIcons(...args: Parameters<typeof refreshTokenIconsImpl>) {
  return refreshTokenIconsImpl(...args);
}
export async function refreshProfile(...args: Parameters<typeof refreshProfileImpl>) {
  return refreshProfileImpl(...args);
}
export function degradedIsSystemic(...args: Parameters<typeof degradedIsSystemicImpl>) {
  return degradedIsSystemicImpl(...args);
}
export function activePoolRefreshedAt(...args: Parameters<typeof activePoolRefreshedAtImpl>) {
  return activePoolRefreshedAtImpl(...args);
}
export function orderAprQueue<T extends { poolId: string; refreshedAt?: string | null }>(
  items: Parameters<typeof orderAprQueueImpl<T>>[0],
) {
  return orderAprQueueImpl(items);
}
