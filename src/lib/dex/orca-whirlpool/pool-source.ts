import "@/lib/engine-host";
import "server-only";
import { assembleOrcaRangeApr } from "./range-apr";
import { discoverOrcaRwaPairs } from "./pairs";
import { loadVolumeProfile } from "@/lib/pool-range-apr";
import { ORCA_ECONOMICS_SOURCE } from "@/lib/range-apr/orca-economics";
import { readOrcaPoolLiquidity, type OrcaPoolLiquidity } from "@/lib/range-apr/orca-liquidity";
import { FEED_KEY_ORCA } from "@/lib/rwa-store-types";
import { solanaIconSources } from "@/lib/token-icons/resolve";
import type { PoolSource } from "@/lib/pool-sources/types";

/**
 * Orca Whirlpool pools of the curated feed (`orca-whirlpool-rwa-v1`): the same range-APR model as Raydium
 * (GeckoTerminal volume and hourly price path on the run's gate, so these pools share the cron's GeckoTerminal
 * queue), Orca API v2 economics, Whirlpool tick arrays on chain (allowlisted pools only), and the Orca assembly
 * (Orca wording and the read-only pool state). Discovery reads only the allowlist (`discoverOrcaRwaPairs`).
 */
export const orcaPoolSource: PoolSource = {
  id: "orca-whirlpool",
  chain: "solana",
  feedKey: FEED_KEY_ORCA,
  displayName: "Orca",
  discover: (options) => discoverOrcaRwaPairs({ sortBy: options.sortBy, fetcher: options.fetcher, signal: options.signal, connection: options.connection }),
  economics: ORCA_ECONOMICS_SOURCE,
  loadProfile: (poolId, fetcher, nowSeconds, upstream) => loadVolumeProfile(poolId, fetcher, nowSeconds, {
    retry: upstream.retry, gate: upstream.gate, economics: ORCA_ECONOMICS_SOURCE,
  }),
  readLiquidity: (poolId, connection) => readOrcaPoolLiquidity(poolId, connection),
  assemble: (poolId, profile, chain, nowSeconds) => assembleOrcaRangeApr(poolId, profile, chain as OrcaPoolLiquidity, nowSeconds),
  iconSources: (fetcher) => solanaIconSources(fetcher),
};
