import "server-only";
import { cache } from "react";
import { unstable_cache } from "next/cache";
import { withTimeout as withTimeoutMs } from "@sofinance/engine/async";
import { getRwaConfig } from "@/lib/config/rwa-env";
import { dexRegistry, protocolPoolReadPolicyFor, readProtocolPools, readProtocolRangeApr } from "@/lib/dex";
import { getPoolAprSnapshot, getRwaPairs } from "@/lib/rwa-store";
import { getRhcAprSnapshot } from "@/lib/dex/uniswap-v4-rhc/snapshot";
import { memoizeRequest } from "@/lib/request-memo";
import { poolAprUnavailableReason } from "@/lib/unified-pools/apr-read-policy";
import { summarizeApr7d } from "@/lib/unified-pools/apr7d";
import { RWA_PAIRS_LIST_QUERY } from "@/lib/rwa-pairs-list";
import type { ProtocolPoolListing } from "@/lib/protocol-pool-types";
import type { TokenIconMap } from "@/lib/token-icons/map";
import type { RhcPoolSummary } from "@/lib/unified-pools/rows";
import { buildHomepagePools, collectedApr7d, collectedApr7dDelayed, toHomepagePoolsSnapshot, type HomepagePool, type HomepagePoolsSnapshot, type HomepageSolanaRow } from "@/lib/homepage-pools";

/** Give up on one server snapshot read after this long; the page then falls back to the client fetch. */
const SNAPSHOT_TIMEOUT_MS = 8_000;
/**
 * Same window as the homepage's ISR `revalidate`.
 * @public Kept exported: src/app/seo-metadata.test.ts reads this declaration from source to pin it to the sitemap window.
 */
export const HOMEPAGE_POOLS_REVALIDATE_SECONDS = 900;

type SolanaSource = { pairs: HomepageSolanaRow[]; tokenIcons?: TokenIconMap; fetchedAt: string; stale: boolean };
type RhcSource = { pools: RhcPoolSummary[]; fetchedAt: string; stale: boolean };

async function readSolana(): Promise<SolanaSource> {
  const result = await getRwaPairs(RWA_PAIRS_LIST_QUERY);
  const body = result as typeof result & { freshness?: { snapshotAt: string; stale: boolean }; tokenIcons?: TokenIconMap };
  return {
    pairs: body.pairs as HomepageSolanaRow[],
    tokenIcons: body.tokenIcons,
    fetchedAt: body.fetchedAt,
    stale: body.freshness?.stale ?? false,
  };
}

/**
 * Venues whose public discovery is on. Production (store on, a database URL, no gateway) includes every
 * enabled venue. Live Byreal is one `cachedDiscovery` read per regeneration, still behind the snapshot
 * timeout, not a call per visitor. A store flag with neither a database URL nor a gateway (hermetic e2e)
 * has nothing to read and must not open a live RPC, so only snapshot-backed venues are asked.
 */
function discoveryIds(): readonly string[] {
  const config = getRwaConfig();
  const unreachable = config.enabled && !config.gatewayUrl && !config.databaseUrl;
  return dexRegistry.enabledPublicPoolDiscoveries().filter((id) => {
    if (!unreachable) return true;
    return protocolPoolReadPolicyFor(id)?.snapshotBacked === true;
  });
}

async function readDiscovery(id: string): Promise<ProtocolPoolListing> {
  const listing = await readProtocolPools(id);
  if (!listing) throw new Error("discovery unavailable");
  return listing;
}

function listingPairs(listing: ProtocolPoolListing): HomepageSolanaRow[] | null {
  if (!("pairs" in listing) || !Array.isArray(listing.pairs)) return null;
  const rows = listing.pairs as HomepageSolanaRow[];
  // EVM pool ids belong on the /pools list, not this Solana snapshot.
  if (rows.some((row) => row.poolAddress.startsWith("0x"))) return [];
  return rows;
}

function listingRhc(listing: ProtocolPoolListing): RhcSource | null {
  if (!("pools" in listing) || !Array.isArray(listing.pools)) return null;
  const fetchedAt = "fetchedAt" in listing && typeof listing.fetchedAt === "string" ? listing.fetchedAt : new Date(0).toISOString();
  const snapshot = "snapshot" in listing ? listing.snapshot : undefined;
  const stale = !!snapshot && typeof snapshot === "object" && "stale" in snapshot && Boolean((snapshot as { stale?: boolean }).stale);
  return { pools: listing.pools as RhcPoolSummary[], fetchedAt, stale };
}

function dedupePairs(rows: readonly HomepageSolanaRow[]): HomepageSolanaRow[] {
  const seen = new Set<string>();
  const out: HomepageSolanaRow[] = [];
  for (const row of rows) {
    if (seen.has(row.poolAddress)) continue;
    seen.add(row.poolAddress);
    out.push(row);
  }
  return out;
}

type AprRef = { key: string; chain: HomepagePool["chain"]; protocol: HomepagePool["protocol"]; poolAddress: string };

/**
 * Estimated highest range APR (7-day) per pool key. The registry's range-APR read is tried first (Byreal and
 * other protocol venues). A venue with no registry payload keeps the saved snapshot used by `/api/pool-range-apr`
 * and the Robinhood Chain snapshot. A failed read, or an estimate that is missing, expired or has no complete
 * day (`status: "new"`), is omitted. Nothing here invents a series.
 */
async function readApr7d(refs: AprRef[]): Promise<{ apr7d: Record<string, number>; apr7dDelayed: Record<string, true> }> {
  const now = Date.now();
  const results = await Promise.allSettled(refs.map(async (ref) => {
    const registryApr = await readProtocolRangeApr(ref.protocol, ref.poolAddress);
    const payload = registryApr ?? (ref.chain === "robinhood" ? await getRhcAprSnapshot(ref.poolAddress) : await getPoolAprSnapshot(ref.poolAddress));
    const state = summarizeApr7d(payload, ref.protocol, now);
    // Expired snapshots are omitted (`summarizeApr7d` → missing). Delayed but still inside 48h keep the number.
    return state.status === "ready" ? ([ref.key, state.aprPct, state.freshness?.delayed === true] as const) : null;
  }));
  // Empty or all-failed results throw, so unstable_cache does not pin {} for 15 minutes.
  return { apr7d: collectedApr7d(refs, results), apr7dDelayed: collectedApr7dDelayed(results) };
}

/*
 * Data-cache boundaries, one per source: the store's gateway call is `cache: "no-store"`, which would otherwise turn
 * the homepage into a per-request render. Inside `unstable_cache` the page stays a static ISR prerender. A failed
 * read throws and is never cached, so one venue being down never pins the others' rows out of the HTML.
 * The discovery cache key includes the DEX id (unstable_cache keys on the function arguments).
 */
const cachedSolana = unstable_cache(readSolana, ["homepage-pools-solana-v3"], {
  revalidate: HOMEPAGE_POOLS_REVALIDATE_SECONDS,
  tags: ["homepage-pools"],
});
const cachedDiscovery = unstable_cache(readDiscovery, ["homepage-pools-discovery-v1"], {
  revalidate: HOMEPAGE_POOLS_REVALIDATE_SECONDS,
  tags: ["homepage-pools"],
});

const cachedApr7d = unstable_cache(readApr7d, ["homepage-pools-apr7d-v7"], {
  revalidate: HOMEPAGE_POOLS_REVALIDATE_SECONDS,
  tags: ["homepage-pools"],
});

const withTimeout = <T>(promise: Promise<T>) => withTimeoutMs(promise, SNAPSHOT_TIMEOUT_MS, { message: "snapshot timeout" });

async function loadListed(): Promise<{ solana: SolanaSource | null; rhc: RhcSource | null }> {
  const [stored, discoveries] = await Promise.all([
    withTimeout(cachedSolana()).then(
      (value) => ({ ok: true as const, value }),
      () => ({ ok: false as const }),
    ),
    Promise.allSettled(discoveryIds().map((id) => withTimeout(cachedDiscovery(id)))),
  ]);
  const pairs: HomepageSolanaRow[] = stored.ok ? [...stored.value.pairs] : [];
  let rhc: RhcSource | null = null;
  let discoveryAt: string | null = null;
  for (const result of discoveries) {
    if (result.status !== "fulfilled") continue;
    const extra = listingPairs(result.value);
    if (extra) {
      pairs.push(...extra);
      if ("fetchedAt" in result.value && typeof result.value.fetchedAt === "string") discoveryAt = result.value.fetchedAt;
      continue;
    }
    const chain = listingRhc(result.value);
    if (!chain) continue;
    rhc = rhc
      ? { pools: [...rhc.pools, ...chain.pools], fetchedAt: chain.fetchedAt, stale: rhc.stale || chain.stale }
      : chain;
  }
  const solana = !stored.ok && pairs.length === 0 ? null : {
    pairs: dedupePairs(pairs),
    tokenIcons: stored.ok ? stored.value.tokenIcons : undefined,
    fetchedAt: stored.ok ? stored.value.fetchedAt : discoveryAt ?? new Date(0).toISOString(),
    stale: stored.ok ? stored.value.stale : false,
  };
  return { solana, rhc };
}

async function readHomepagePoolsSnapshot(): Promise<HomepagePoolsSnapshot | null> {
  const input = await loadListed();
  if (!input.solana && !input.rhc) return null;
  // The homepage ranks every candidate by its 7-day APR (top 5 above the TVL floor; "See all N" uses /pools'
  // default view), so every pool has its APR read: Solana pools always, Robinhood Chain pools with
  // RHC_APR7D_ENABLED, as on `/pools`.
  const refs: AprRef[] = buildHomepagePools({ solana: input.solana?.pairs, rhc: input.rhc?.pools })
    .filter((pool) => poolAprUnavailableReason(pool.chain) === null)
    .map(({ key, chain, protocol, poolAddress }) => ({ key, chain, protocol, poolAddress }));
  // If the APR read fails, the snapshot keeps an empty map: the top 5 then has no rows until the client has APRs.
  const apr = await withTimeout(cachedApr7d(refs)).catch(() => ({ apr7d: {}, apr7dDelayed: {} }));
  return toHomepagePoolsSnapshot({ ...input, apr7d: apr.apr7d, apr7dDelayed: apr.apr7dDelayed });
}

/**
 * Pools for the homepage, `/pools` and `/pools/[slug]`. The saved `/api/rwa-pairs` list (Raydium, and the Meteora
 * and Orca rows the store publishes) is merged with every registry venue whose public discovery is enabled.
 * Byreal stays on `/api/protocol-pools` (live, not the RWA snapshot): MCP `readListedPairs` and `/api/rwa-pairs`
 * stay the saved store, with no RPC on that path. Byreal is included here once per regeneration, not per visitor.
 * If every source fails, this returns null and the page loads from the client.
 * `/pools/[slug]` calls this from both `generateMetadata` and the page; memoize so those two reads share one
 * `rwa_apr_latest` pass.
 */
export const loadHomepagePoolsSnapshot = cache(memoizeRequest(readHomepagePoolsSnapshot, () => "homepage-pools"));
