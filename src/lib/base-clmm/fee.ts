import "server-only";

import { parseAbi, type PublicClient } from "viem";
import {
  BASE_POOLS, isAerodromePool, isV4Pool, UNISWAP_V4_STATE_VIEW, type BasePool,
} from "@sofinance/engine/protocols/base-cl";
import { BASE_MARKET_CACHE_MS } from "./live";
import { basePublicClient } from "./pool-state";
import { readBasePoolApr, readBasePoolAprs, type BaseAprRecord } from "./apr-store";

const FEE_ABI = parseAbi(["function fee() view returns (uint24)"]);
const UNSTAKED_FEE_ABI = parseAbi(["function unstakedFee() view returns (uint24)"]);
const STATE_VIEW_ABI = parseAbi([
  "function getSlot0(bytes32 poolId) view returns (uint160 sqrtPriceX96, int24 tick, uint24 protocolFee, uint24 lpFee)",
]);

export type BaseFeeSource = "live" | "saved" | "listed";

export type BasePoolFee = {
  feePips: number;
  feeBps: number;
  source: BaseFeeSource;
  /** True when the live read failed and a saved or listed fee is standing in. */
  delayed: boolean;
  unstakedFeePips: number | null;
  /** Share of the swap fee an unstaked LP keeps. 1 on Uniswap; Aerodrome cuts `unstakedFee`. */
  lpFeeFraction: number;
};

type CacheRow = { at: number; fees: Map<string, BasePoolFee> };
let cache: CacheRow | null = null;
let inflight: Promise<Map<string, BasePoolFee>> | null = null;
const lastLive = new Map<string, { feePips: number; unstakedFeePips: number | null }>();

type Reader = (pool: BasePool) => Promise<BasePoolFee>;
let override: Reader | null = null;

export function setBasePoolFeeReader(reader: Reader | null): void {
  override = reader;
}

export function resetBasePoolFeesForTests(): void {
  cache = null;
  inflight = null;
  lastLive.clear();
  override = null;
}

export function feeBpsFromPips(feePips: number): number {
  return feePips / 100;
}

export function feeRateFromPips(feePips: number): number {
  return feePips / 1_000_000;
}

export function lpFeeFractionFromUnstaked(unstakedFeePips: number | null): number {
  if (unstakedFeePips === null || !Number.isFinite(unstakedFeePips) || unstakedFeePips <= 0) return 1;
  return Math.min(1, Math.max(0, 1 - unstakedFeePips / 1_000_000));
}

function listedFee(pool: BasePool, unstakedFeePips: number | null = null): BasePoolFee {
  const feePips = pool.listedFeeBps * 100;
  return {
    feePips, feeBps: pool.listedFeeBps, source: "listed", delayed: true,
    unstakedFeePips, lpFeeFraction: lpFeeFractionFromUnstaked(unstakedFeePips),
  };
}

function fromPips(feePips: number, source: BaseFeeSource, unstakedFeePips: number | null): BasePoolFee {
  return {
    feePips, feeBps: feeBpsFromPips(feePips), source, delayed: source !== "live",
    unstakedFeePips, lpFeeFraction: lpFeeFractionFromUnstaked(unstakedFeePips),
  };
}

function savedFeePips(saved: BaseAprRecord | null | undefined): number | undefined {
  return saved?.feePips ?? [...(saved?.days ?? [])].reverse().find((day) => typeof day.feePips === "number")?.feePips;
}

function feeFromSaved(pool: BasePool, saved: BaseAprRecord | null | undefined): BasePoolFee {
  const remembered = lastLive.get(pool.poolId.toLowerCase());
  if (remembered) return fromPips(remembered.feePips, "saved", remembered.unstakedFeePips);
  const savedPips = savedFeePips(saved);
  if (typeof savedPips === "number" && Number.isFinite(savedPips) && savedPips >= 0) {
    return fromPips(savedPips, "saved", saved?.unstakedFeePips ?? null);
  }
  return listedFee(pool, saved?.unstakedFeePips ?? null);
}

async function fallbackFee(pool: BasePool): Promise<BasePoolFee> {
  const saved = await readBasePoolApr(pool.poolId).catch(() => null);
  return feeFromSaved(pool, saved);
}

async function fallbackFees(pools: readonly BasePool[]): Promise<Map<string, BasePoolFee>> {
  const saved = await readBasePoolAprs(pools.map((pool) => pool.poolId)).catch(() => new Map<string, BaseAprRecord>());
  const fees = new Map<string, BasePoolFee>();
  for (const pool of pools) fees.set(pool.poolId, feeFromSaved(pool, saved.get(pool.poolId.toLowerCase())));
  return fees;
}

type FeeCall =
  | { address: `0x${string}`; abi: typeof STATE_VIEW_ABI; functionName: "getSlot0"; args: [`0x${string}`] }
  | { address: `0x${string}`; abi: typeof FEE_ABI; functionName: "fee" }
  | { address: `0x${string}`; abi: typeof UNSTAKED_FEE_ABI; functionName: "unstakedFee" };

async function readLiveFees(client: PublicClient): Promise<Map<string, { feePips: number; unstakedFeePips: number | null }>> {
  const contracts: FeeCall[] = [];
  for (const pool of BASE_POOLS) {
    if (isV4Pool(pool)) {
      contracts.push({
        address: UNISWAP_V4_STATE_VIEW, abi: STATE_VIEW_ABI, functionName: "getSlot0",
        args: [pool.poolId as `0x${string}`],
      });
      continue;
    }
    contracts.push({ address: pool.poolId as `0x${string}`, abi: FEE_ABI, functionName: "fee" });
    if (isAerodromePool(pool)) {
      contracts.push({ address: pool.poolId as `0x${string}`, abi: UNSTAKED_FEE_ABI, functionName: "unstakedFee" });
    }
  }
  const results = await client.multicall({ allowFailure: true, contracts });
  const out = new Map<string, { feePips: number; unstakedFeePips: number | null }>();
  let index = 0;
  for (const pool of BASE_POOLS) {
    if (isV4Pool(pool)) {
      const row = results[index++];
      if (row?.status === "success") {
        const slot = row.result as readonly [bigint, number, number, number];
        out.set(pool.poolId, { feePips: Number(slot[3]), unstakedFeePips: null });
      }
      continue;
    }
    const feeRow = results[index++];
    let unstaked: number | null = null;
    if (isAerodromePool(pool)) {
      const unstakedRow = results[index++];
      if (unstakedRow?.status === "success") unstaked = Number(unstakedRow.result);
    }
    if (feeRow?.status === "success") {
      out.set(pool.poolId, { feePips: Number(feeRow.result), unstakedFeePips: unstaked });
    }
  }
  return out;
}

async function loadBasePoolFees(now: number): Promise<Map<string, BasePoolFee>> {
  const fees = new Map<string, BasePoolFee>();
  let live: Map<string, { feePips: number; unstakedFeePips: number | null }> | null = null;
  try {
    live = await readLiveFees(basePublicClient() as PublicClient);
  } catch {
    live = null;
  }
  const missing: BasePool[] = [];
  for (const pool of BASE_POOLS) {
    const observed = live?.get(pool.poolId);
    if (observed && Number.isFinite(observed.feePips) && observed.feePips >= 0) {
      lastLive.set(pool.poolId.toLowerCase(), observed);
      fees.set(pool.poolId, fromPips(observed.feePips, "live", observed.unstakedFeePips));
    } else {
      missing.push(pool);
    }
  }
  if (missing.length > 0) {
    const fallback = await fallbackFees(missing);
    for (const pool of missing) fees.set(pool.poolId, fallback.get(pool.poolId) ?? listedFee(pool));
  }
  cache = { at: now, fees };
  return fees;
}

/** Live on-chain fee for every Base pool, cached with the market TTL. Failed reads fall back without looking live. */
export async function readBasePoolFees(now = Date.now()): Promise<Map<string, BasePoolFee>> {
  if (override) {
    const rows = new Map<string, BasePoolFee>();
    for (const pool of BASE_POOLS) rows.set(pool.poolId, await override(pool));
    return rows;
  }
  if (cache && now - cache.at < BASE_MARKET_CACHE_MS) return cache.fees;
  if (inflight) return inflight;
  const load = loadBasePoolFees(now).finally(() => {
    if (inflight === load) inflight = null;
  });
  inflight = load;
  return load;
}

export async function readBasePoolFee(pool: BasePool, now = Date.now()): Promise<BasePoolFee> {
  if (override) return override(pool);
  const fees = await readBasePoolFees(now);
  return fees.get(pool.poolId) ?? fallbackFee(pool);
}
