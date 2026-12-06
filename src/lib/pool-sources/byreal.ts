import "@/lib/engine-host";
import "server-only";
import { assembleByrealRangeApr, byrealEconomicsSource } from "../dex/byreal-clmm/range-apr.server";
import { discoverByrealRwaPairs } from "../dex/byreal-clmm/pairs.server";
import { loadVolumeProfile } from "../pool-range-apr";
import { readByrealPoolLiquidity } from "../range-apr/byreal-liquidity";
import { FEED_KEY_BYREAL } from "../rwa-store-types";
import { solanaIconSources } from "../token-icons/resolve";
import type { PoolSource } from "./types";

/**
 * Byreal CLMM pools of the curated feed (`byreal-clmm-rwa-v1`): the same range-APR model as Raydium and Orca (GeckoTerminal
 * volume and hourly price path on the run's gate, so these pools share the cron's GeckoTerminal queue), the pool's on-chain
 * fee and vaults as economics, Byreal tick arrays on chain (allowlisted pools only) and the Byreal assembly. Discovery
 * reads only the allowlist (`discoverByrealRwaPairs`).
 */
const economics = byrealEconomicsSource();

export const byrealPoolSource: PoolSource = {
  id: "byreal-clmm",
  chain: "solana",
  feedKey: FEED_KEY_BYREAL,
  displayName: "Byreal",
  discover: (options) => discoverByrealRwaPairs({ sortBy: options.sortBy, fetcher: options.fetcher, signal: options.signal }),
  economics,
  loadProfile: (poolId, fetcher, nowSeconds, upstream) => loadVolumeProfile(poolId, fetcher, nowSeconds, {
    retry: upstream.retry, gate: upstream.gate, economics,
  }),
  readLiquidity: (poolId, connection) => readByrealPoolLiquidity(poolId, connection),
  assemble: (poolId, profile, chain, nowSeconds) => assembleByrealRangeApr(poolId, profile, chain, nowSeconds),
  iconSources: (fetcher) => solanaIconSources(fetcher),
};
