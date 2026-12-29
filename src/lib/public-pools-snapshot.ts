import "server-only";
import { cache } from "react";
import { unstable_cache } from "next/cache";
import { withTimeout as withTimeoutMs } from "@sofinance/engine/async";
import { dexRegistry, protocolPoolReadPolicyFor, readProtocolPools, readProtocolRangeApr } from "@/lib/dex";
import { uiFor, venueListsPublicCryptoPools } from "@/lib/dex/ui";
import { getRhcAprSnapshot } from "@/lib/dex/uniswap-v4-rhc/snapshot";
import { loadHomepagePoolsSnapshot, HOMEPAGE_POOLS_REVALIDATE_SECONDS } from "@/lib/homepage-pools-snapshot";
import type { HomepagePool, HomepagePoolsSnapshot } from "@/lib/homepage-pools";
import { listedPublicPools } from "@/lib/public-pool-slugs";
import {
  buildPublicPoolsFeed,
  publishPublicApr7d,
  type PublicAprBasis,
  type PublicPoolsFeed,
} from "@/lib/public-pools";
import { getPoolAprSnapshot } from "@/lib/rwa-store";
import { memoizeRequest } from "@/lib/request-memo";
import { basePool, type BasePoolRow } from "@/lib/unified-pools/rows";
import type { PoolRangeAprPayload } from "@/lib/range-apr/types";
import type { ProtocolPoolListing } from "@/lib/protocol-pool-types";

const SNAPSHOT_TIMEOUT_MS = 8_000;
const withTimeout = <T>(promise: Promise<T>) => withTimeoutMs(promise, SNAPSHOT_TIMEOUT_MS, { message: "snapshot timeout" });

type BaseListing = { pools: HomepagePool[]; fetchedAt: string };
type AprPublication = { apr_7d: number | null; apr_basis: PublicAprBasis | null };

function listingBasePools(listing: ProtocolPoolListing): HomepagePool[] {
  if (!("pairs" in listing) || !Array.isArray(listing.pairs)) return [];
  return (listing.pairs as BasePoolRow[]).flatMap((row) => {
    const pool = basePool(row);
    return pool ? [pool] : [];
  });
}

async function readBaseListing(): Promise<BaseListing> {
  const ids = dexRegistry.enabledPublicPoolDiscoveries().filter((id) => venueListsPublicCryptoPools(id));
  if (ids.length === 0) return { pools: [], fetchedAt: new Date(0).toISOString() };
  const results = await Promise.allSettled(ids.map((id) => withTimeout(readProtocolPools(id))));
  const pools: HomepagePool[] = [];
  let fetchedAt = new Date(0).toISOString();
  let failed = 0;
  for (const result of results) {
    if (result.status !== "fulfilled" || !result.value) {
      failed += 1;
      continue;
    }
    const extra = listingBasePools(result.value);
    pools.push(...extra);
    if ("fetchedAt" in result.value && typeof result.value.fetchedAt === "string") fetchedAt = result.value.fetchedAt;
  }
  // A total upstream failure must not be stored as an empty listing for 15 minutes.
  if (failed === ids.length) throw new Error("Base pool listing unavailable");
  return { pools, fetchedAt };
}

const cachedBaseListing = unstable_cache(readBaseListing, ["public-pools-base-v2"], {
  revalidate: HOMEPAGE_POOLS_REVALIDATE_SECONDS,
  tags: ["homepage-pools", "public-pools"],
});

/**
 * Same payload the site uses for the 7d figure: registry range APR first, then the saved
 * RWA snapshot Meteora/Orca `/pools` reads, or the Robinhood Chain snapshot.
 */
export async function readAprPayload(pool: HomepagePool): Promise<PoolRangeAprPayload | null> {
  try {
    const registryApr = await readProtocolRangeApr(pool.protocol, pool.poolAddress);
    if (registryApr) return registryApr as PoolRangeAprPayload;
  } catch {
    // Fall through to the saved snapshot the page uses when the live route is off.
  }
  const rangeApr = uiFor(pool.protocol).rangeApr;
  try {
    if (rangeApr?.route === "pool" || rangeApr?.rwaListRoute === "pool") {
      return await getPoolAprSnapshot(pool.poolAddress);
    }
    if (protocolPoolReadPolicyFor(pool.protocol)?.snapshotBacked) {
      return await getRhcAprSnapshot(pool.poolAddress) as PoolRangeAprPayload;
    }
  } catch {
    return null;
  }
  return null;
}

async function readListedPoolsSnapshot(): Promise<HomepagePoolsSnapshot | null> {
  const homepage = await loadHomepagePoolsSnapshot();
  // Base discovery returns the catalog even when live markets fail, and that read calls
  // GeckoTerminal. A missing homepage snapshot must stay null so `/pools/[slug]` keeps the
  // client fallback (Byreal and the other hermetic pages). Do not start the Base read first.
  if (!homepage) return null;
  const base = await withTimeout(cachedBaseListing()).catch(() => ({ pools: [] as HomepagePool[], fetchedAt: new Date(0).toISOString() }));
  const seen = new Set<string>();
  const pools = [...homepage.pools, ...base.pools].filter((pool) => (seen.has(pool.key) ? false : (seen.add(pool.key), true)));
  const updated = [...homepage.updated];
  if (base.pools.length > 0) updated.push({ chain: "base", fetchedAt: base.fetchedAt, stale: false });
  return {
    pools,
    apr7d: homepage.apr7d,
    ...(homepage.apr7dDelayed ? { apr7dDelayed: homepage.apr7dDelayed } : {}),
    tokenIcons: homepage.tokenIcons,
    updated,
  };
}

const loadListedPoolsSnapshot = cache(memoizeRequest(readListedPoolsSnapshot, () => "public-listed-pool-rows"));

async function readAprPublications(): Promise<Record<string, AprPublication>> {
  const snapshot = await loadListedPoolsSnapshot();
  const pools = listedPublicPools(snapshot?.pools ?? []);
  if (pools.length === 0) return {};
  const now = Date.now();
  const results = await Promise.allSettled(pools.map(async (pool) => {
    const payload = await readAprPayload(pool);
    return [pool.key, payload, publishPublicApr7d(payload, pool.protocol, now)] as const;
  }));
  const payloads = results.flatMap((result) => (result.status === "fulfilled" ? [result.value[1]] : []));
  // No payload at all is an outage. Expired or capped snapshots still count as a successful read.
  if (payloads.length === 0 || payloads.every((payload) => payload === null)) {
    throw new Error("APR snapshots unavailable");
  }
  const aprByKey: Record<string, AprPublication> = {};
  for (const result of results) {
    if (result.status !== "fulfilled") continue;
    aprByKey[result.value[0]] = result.value[2];
  }
  return aprByKey;
}

const cachedAprPublications = unstable_cache(readAprPublications, ["public-pools-apr-v2"], {
  revalidate: HOMEPAGE_POOLS_REVALIDATE_SECONDS,
  tags: ["homepage-pools", "public-pools"],
});

function mergePublishedApr(snapshot: HomepagePoolsSnapshot, aprByKey: Record<string, AprPublication>): HomepagePoolsSnapshot {
  const apr7d = { ...snapshot.apr7d };
  for (const [key, publication] of Object.entries(aprByKey)) {
    if (typeof publication.apr_7d === "number" && Number.isFinite(publication.apr_7d)) apr7d[key] = publication.apr_7d;
  }
  return { ...snapshot, apr7d };
}

async function readPublicListedSnapshot(): Promise<HomepagePoolsSnapshot | null> {
  const snapshot = await loadListedPoolsSnapshot();
  if (!snapshot) return null;
  const aprByKey = await withTimeout(cachedAprPublications()).catch(() => null);
  return aprByKey ? mergePublishedApr(snapshot, aprByKey) : snapshot;
}

/** Homepage snapshot plus listed Base pools, for `/pools/[slug]`, sitemap, JSON and OG. */
export const loadPublicListedSnapshot = cache(memoizeRequest(readPublicListedSnapshot, () => "public-listed-pools"));

async function readPublicPoolsFeed(): Promise<PublicPoolsFeed | null> {
  const snapshot = await loadListedPoolsSnapshot();
  if (!snapshot) return null;
  const aprByKey = await withTimeout(cachedAprPublications()).catch(() => ({} as Record<string, AprPublication>));
  const updatedAt = snapshot.updated.map((row) => row.fetchedAt).filter(Boolean).sort().at(-1) ?? new Date().toISOString();
  return buildPublicPoolsFeed({ pools: snapshot.pools, aprByKey, updatedAt });
}

/** Cached public feed used by `/api/pools` and pool OG cards. */
export const loadPublicPoolsFeed = cache(memoizeRequest(readPublicPoolsFeed, () => "public-pools-feed"));
