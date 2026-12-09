import "@/lib/engine-host";
import "server-only";

import type { Connection } from "@solana/web3.js";
import { rpcConnection } from "@sofinance/engine/rpc";
import { byrealAllowlistedPool } from "@sofinance/engine/protocols/byreal/constants";
import { byrealTradeFeeFraction } from "@sofinance/engine/protocols/byreal/layout";
import { AsyncCache } from "@/lib/async-cache";
import {
  assemblePoolRangeApr, loadVolumeProfileResilient, profileTtl, type EconomicsUpstream, type FetchPoolRangeAprOptions, type LoadedPoolEconomicsSource, type VolumeProfile,
} from "@/lib/pool-range-apr";
import { VOLUME_WINDOW_DAYS } from "@/lib/range-apr/daily-volume";
import { readByrealPoolLiquidity } from "@/lib/range-apr/byreal-liquidity";
import type { OnchainPoolLiquidity } from "@/lib/range-apr/onchain-liquidity";
import { RANGE_APR_REFERENCE_CAPITAL_USD } from "@/lib/range-apr/range-apr";
import type { PoolEconomics } from "@/lib/range-apr/raydium-economics";
import type { PoolRangeAprPayload } from "@/lib/range-apr/types";
import { byrealReadDeps, geckoPool, vaultBalances, vaultUsd, type GeckoPool } from "./pairs.server";
import { readByrealPool, type ByrealPoolSnapshot } from "./open.server";

/**
 * Read-only Byreal range APR: the SAME model and payload as Raydium's `/api/pool-range-apr` and Orca's (GeckoTerminal
 * volume and hourly price path, preset ranges from `resolvePresetRanges`), with Byreal economics (on-chain trade fee, protocol and
 * fund cuts, vault balances, GeckoTerminal prices for TVL) and liquidity from Byreal's tick arrays. Nothing here builds or
 * signs transactions, and Byreal's own volume and fee APR are not used.
 */
export const BYREAL_RANGE_APR_ASSUMPTIONS = [
  `Estimate, not a prediction. Uses the last ${VOLUME_WINDOW_DAYS} complete UTC days of pool volume (GeckoTerminal, current day excluded) against the pool's liquidity right now (on-chain Byreal tick arrays).`,
  "Fees = volume that traded inside your range × pool fee rate × the share LPs keep (Byreal keeps its protocol and fund cuts) × your share of the liquidity in each price bin.",
  "Volume only counts while the price is inside your range, using hourly price history; time out of range collects nothing.",
  "Assumes volume, other LPs' liquidity and prices behave like the recent past. Excludes impermanent loss, rewards, swap and rent costs.",
  `Rate shown for a ~$${RANGE_APR_REFERENCE_CAPITAL_USD} deposit; larger deposits dilute their own share of the fees.`,
].join(" ");

const BYREAL_CHAIN_SOURCE = "Solana RPC: Byreal pool account + tick arrays (liquidity per price bin)";
const BYREAL_ECONOMICS_SOURCE_TEXT = "Solana RPC: Byreal pool and fee config accounts, vault balances; GeckoTerminal pool (token prices, reserve)";

export type ByrealRangeAprPayload = PoolRangeAprPayload & { protocol: "byreal-clmm"; readOnly: true };

/** Token1 per token0 in UI units, from the pool's sqrt price. */
export function byrealPriceOf(sqrtPriceX64: bigint, decimals0: number, decimals1: number): number {
  const sqrt = Number(sqrtPriceX64) / 2 ** 64;
  return sqrt * sqrt * 10 ** (decimals0 - decimals1);
}

/**
 * Pure: the pool's economics in the shape the range-APR model uses. Null when the fee, the cuts, the vault amounts or a
 * USD TVL are missing (the caller reports "unavailable" rather than guessing).
 */
export function byrealPoolEconomics(
  pool: ByrealPoolSnapshot, balances: { ui0: number; ui1: number } | null, tvlUsd: number | null,
): PoolEconomics | null {
  const feeRate = byrealTradeFeeFraction(pool.state.tradeFeeRate, pool.config.tradeFeeRate);
  const price = byrealPriceOf(pool.state.sqrtPriceX64, pool.state.decimals0, pool.state.decimals1);
  if (feeRate === null || !balances || tvlUsd === null || !(tvlUsd > 0) || !Number.isFinite(price) || !(price > 0)) return null;
  return {
    mintA: pool.state.mint0, mintB: pool.state.mint1, decimalsA: pool.state.decimals0, decimalsB: pool.state.decimals1,
    feeRate, tvlUsd, price, mintAmountA: balances.ui0, mintAmountB: balances.ui1,
    protocolFeeRate: pool.config.protocolFeeRate, fundFeeRate: pool.config.fundFeeRate,
    // Byreal's own published volume and fee APR are not used: volume comes from GeckoTerminal's daily candles.
    weekVolumeUsd: null, dayFeeApr: null, weekFeeApr: null,
  };
}

/** TVL: the vaults at GeckoTerminal's token prices, else GeckoTerminal's reserve (the same rule as the pools list). */
async function loadByrealEconomics(
  poolId: string, fetcher: typeof fetch, signal?: AbortSignal, connection: Connection = rpcConnection(), upstream: EconomicsUpstream = {},
): Promise<PoolEconomics | null> {
  // The GeckoTerminal read starts before the RPC read: it queues on the shared gate ahead of the profile's candle calls, so
  // a 429 on a candle call cannot refuse the pool read that was already waiting its turn.
  const geckoRead = geckoPool(poolId, fetcher, { signal, gate: upstream.gate, retry: upstream.retry });
  const pool = await readByrealPool(byrealReadDeps(connection), poolId);
  const [gecko, balances]: [GeckoPool | null, Awaited<ReturnType<typeof vaultBalances>>] = await Promise.all([
    geckoRead, vaultBalances(connection, pool),
  ]);
  const priced = gecko ? await vaultUsd(connection, pool, gecko.priceByMint) : null;
  return byrealPoolEconomics(pool, balances, priced ?? gecko?.reserveUsd ?? null);
}

function byrealEconomicsSource(connection?: Connection): LoadedPoolEconomicsSource {
  return {
    name: "Byreal", protocol: "byreal-clmm", source: BYREAL_ECONOMICS_SOURCE_TEXT,
    load: (poolId, fetcher, signal, upstream) => loadByrealEconomics(poolId, fetcher, signal, connection, upstream),
  };
}

export const isAllowlistedByrealPool = (poolId: string) => byrealAllowlistedPool(poolId) !== null;

const volumeCache = new AsyncCache<VolumeProfile>({ ttlMs: 30 * 60_000, failureTtlMs: 15_000, ttlFor: profileTtl });
const chainCache = new AsyncCache<OnchainPoolLiquidity>({ ttlMs: 30_000, failureTtlMs: 15_000 });

export function clearByrealRangeAprCache() {
  volumeCache.clear();
  chainCache.clear();
}

/** Pure: shared assembly plus Byreal wording and sources. */
export function assembleByrealRangeApr(poolId: string, profile: VolumeProfile, chain: OnchainPoolLiquidity, nowSeconds: number): ByrealRangeAprPayload {
  const payload = assemblePoolRangeApr(poolId, profile, chain, nowSeconds, { assumptions: BYREAL_RANGE_APR_ASSUMPTIONS, chainSource: BYREAL_CHAIN_SOURCE });
  return { ...payload, protocol: "byreal-clmm", readOnly: true };
}

export type FetchByrealRangeAprOptions = Omit<FetchPoolRangeAprOptions, "connection"> & { connection?: Connection };

export async function fetchByrealRangeApr(poolId: string, options: FetchByrealRangeAprOptions = {}): Promise<ByrealRangeAprPayload> {
  if (!isAllowlistedByrealPool(poolId)) throw new Error("Byreal pool is not allowlisted");
  const fetcher = options.fetcher ?? fetch;
  const nowSeconds = options.nowSeconds ?? Math.floor(Date.now() / 1000);
  const loadProfile = () => loadVolumeProfileResilient(poolId, fetcher, nowSeconds, {
    retry: options.retry, gate: options.gate, economics: byrealEconomicsSource(options.connection),
  });
  const loadChain = () => readByrealPoolLiquidity(poolId, options.connection);
  const [profile, chain] = options.bypassCache
    ? await Promise.all([loadProfile(), loadChain()])
    : await Promise.all([volumeCache.get(poolId, loadProfile), chainCache.get(poolId, loadChain)]);
  return assembleByrealRangeApr(poolId, profile, chain, nowSeconds);
}
