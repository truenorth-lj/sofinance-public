import "server-only";

import type { Connection } from "@solana/web3.js";
import { rpcConnection } from "@sofinance/engine/rpc";
import { ORCA_ALLOWLISTED_POOLS, ORCA_API_V2 } from "@sofinance/engine/protocols/orca/constants";
import { fetchOrcaPools, type FetchOrcaPoolsOptions, type OrcaPoolSummary } from "@sofinance/engine/protocols/orca/discovery";
import { estimateFeeAprPct, FEE_APR_ESTIMATE_LABEL, hasFreezeTag, isToken2022Program, PAIRING_RULE_SUMMARY } from "@/lib/rwa-pairing";
import { readMintSafety, type MintSafety } from "@/lib/onchain-mint-freeze";
import { unsupportedOf } from "@/lib/pool-mint-unsupported";
import { applyOnchainFreezeRisk, sortPairs, type DiscoverRwaPairsResult, type RwaPairRow, type RwaPairSortBy } from "@/lib/rwa-pairs";

/** Where the Orca rows come from (both the preview `/api/protocol-pools` read and the published feed). */
const ORCA_SOURCE = `${ORCA_API_V2}/pools/{address} (curated allowlist: ${ORCA_ALLOWLISTED_POOLS.map((pool) => `${pool.wrappedSymbol}/${pool.plainSymbol}`).join(", ")}); Solana RPC: mint freeze authority`;

/** Read-only Orca rows in the `/api/rwa-pairs` row shape (protocol "orca-whirlpool"). */
export function orcaPairRow(pool: OrcaPoolSummary, onchain: ReadonlyMap<string, MintSafety> = new Map()): RwaPairRow {
  const { spec } = pool;
  // Display order follows the allowlist (wrapped first), like Raydium allowlisted pools.
  // Freeze risk: the mint's on-chain freeze authority; Orca's API tags only when the chain read failed.
  const freezeRiskA = onchain.get(pool.mintA)?.freezeAuthority ?? hasFreezeTag(pool.tagsA);
  const freezeRiskB = onchain.get(pool.mintB)?.freezeAuthority ?? hasFreezeTag(pool.tagsB);
  const unsupported = unsupportedOf([[pool.mintA, onchain.get(pool.mintA)], [pool.mintB, onchain.get(pool.mintB)]]);
  return {
    poolAddress: pool.poolAddress,
    protocol: "orca-whirlpool",
    mintA: pool.mintA,
    mintB: pool.mintB,
    symbolA: pool.symbolA || (pool.mintA === spec.mintA ? spec.wrappedSymbol : spec.plainSymbol),
    symbolB: pool.symbolB || (pool.mintB === spec.mintB ? spec.plainSymbol : spec.wrappedSymbol),
    nameA: pool.nameA,
    nameB: pool.nameB,
    baseSymbol: spec.baseSymbol,
    wrappedSymbol: spec.wrappedSymbol,
    plainSymbol: spec.plainSymbol,
    wrapKind: spec.wrapKind,
    relatedness: "allowlisted",
    qualificationA: "allowlist",
    qualificationB: "allowlist",
    preferredTags: false,
    jupiterTagsA: [],
    jupiterTagsB: [],
    feeRate: pool.feeRate,
    feeTierBps: pool.feeTierBps,
    // NVDA/NVDAx: the tier is the base fee; the charged fee rises with volatility.
    ...(pool.adaptiveFeeEnabled ? { adaptiveFee: true as const } : {}),
    tvlUsd: pool.tvlUsd,
    volume24hUsd: pool.volume24hUsd,
    // LP share (Orca keeps protocolFeeRate of every swap fee).
    fees24hUsd: pool.lpFees24hUsd,
    raydiumFeeApr24h: null,
    estimatedFeeAprPct: pool.tvlUsd !== null && pool.lpFees24hUsd !== null ? estimateFeeAprPct(pool.lpFees24hUsd, pool.tvlUsd) : null,
    estimatedFeeAprLabel: FEE_APR_ESTIMATE_LABEL,
    token2022A: isToken2022Program(pool.programA),
    token2022B: isToken2022Program(pool.programB),
    freezeRiskA,
    freezeRiskB,
    freezeRisk: freezeRiskA || freezeRiskB,
    ...(unsupported ? { unsupported } : {}),
  };
}

export type OrcaPairsResult = {
  protocol: "orca-whirlpool";
  readOnly: true;
  pairs: RwaPairRow[];
  fetchedAt: string;
  source: string;
  /** Where freeze risk came from: the mints on chain, or Orca's API tags when the chain read failed. */
  freezeAuthoritySource: "onchain" | "api-tags";
};

const CACHE_TTL_MS = 60_000;
let cache: { at: number; result: OrcaPairsResult } | null = null;

export async function discoverOrcaPairs(
  options: FetchOrcaPoolsOptions & { bypassCache?: boolean; connection?: Connection } = {},
): Promise<OrcaPairsResult> {
  if (!options.bypassCache && cache && Date.now() - cache.at < CACHE_TTL_MS) return cache.result;
  const pools = await fetchOrcaPools(options);
  const mints = pools.flatMap((pool) => [pool.mintA, pool.mintB]);
  let freeze = new Map<string, MintSafety>();
  try {
    if (mints.length > 0) freeze = await readMintSafety(options.connection ?? rpcConnection(), mints);
  } catch { /* RPC down: fall back to API tags */ }
  const onchain = mints.every((mint) => freeze.has(mint));
  const result: OrcaPairsResult = {
    protocol: "orca-whirlpool",
    readOnly: true,
    pairs: pools.map((pool) => orcaPairRow(pool, freeze)),
    fetchedAt: new Date().toISOString(),
    source: ORCA_SOURCE,
    freezeAuthoritySource: onchain ? "onchain" : "api-tags",
  };
  if (!options.bypassCache) cache = { at: Date.now(), result };
  return result;
}

type DiscoverOrcaRwaOptions = Omit<FetchOrcaPoolsOptions, "strict"> & {
  sortBy?: RwaPairSortBy;
  /** Solana RPC for the mint read; `null` skips it (tests: freeze risk then comes from Orca's tags). */
  connection?: Connection | null;
};

/**
 * The Orca side of the RWA scan, published as the `orca-whirlpool-rwa-v1` generation. Only the curated allowlist
 * is read (one Orca API v2 request per pool, no search): a pool is listed when it answers and passes the engine gate
 * (pool id, mint pair and WhirlpoolsConfig match, no Orca warning). Fails closed: any pool request failing throws,
 * so a partial list is never published (the feed keeps its last generation). Freeze risk, the Token-2022 block and
 * ScaledUi multipliers come from the shared mint read (`applyOnchainFreezeRisk`), like the other Solana feeds.
 */
export async function discoverOrcaRwaPairs(options: DiscoverOrcaRwaOptions = {}): Promise<DiscoverRwaPairsResult & { scanStats: Record<string, number> }> {
  const { sortBy, connection, ...fetchOptions } = options;
  const pools = await fetchOrcaPools({ ...fetchOptions, strict: true });
  options.signal?.throwIfAborted();
  const observedAt = new Date().toISOString();
  const freeze = await applyOnchainFreezeRisk(pools.map((pool) => orcaPairRow(pool)), connection === null ? null : connection ?? rpcConnection());
  const pairs = sortPairs(freeze.pairs, sortBy ?? "estimatedFeeApr");
  const allowlisted = fetchOptions.poolAddresses?.length ?? ORCA_ALLOWLISTED_POOLS.length;
  return {
    pairs,
    scannedPools: allowlisted,
    pagesFetched: 1,
    fetchedAt: observedAt,
    pairingRuleSummary: PAIRING_RULE_SUMMARY,
    estimatedFeeAprLabel: FEE_APR_ESTIMATE_LABEL,
    source: ORCA_SOURCE,
    freezeRiskSource: freeze.source,
    scanStats: { allowlisted, listed: pairs.length, gated: allowlisted - pairs.length, blocked: pairs.filter((pair) => pair.blocked).length },
    discovery: {
      sourcePages: Object.fromEntries(pairs.map((pair) => [pair.poolAddress, 1])),
      poolObservedAt: Object.fromEntries(pairs.map((pair) => [pair.poolAddress, observedAt])),
      pageCounts: [allowlisted],
      // Allowlist only: no Jupiter tag or xStocks list qualification is read.
      qualificationObservedAt: {},
    },
  };
}
