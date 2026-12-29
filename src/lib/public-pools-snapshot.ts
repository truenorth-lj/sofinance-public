import "server-only";
import { cache } from "react";
import { unstable_cache } from "next/cache";
import { withTimeout as withTimeoutMs } from "@sofinance/engine/async";
import { dexRegistry, readProtocolPools, readProtocolRangeApr } from "@/lib/dex";
import { uiFor } from "@/lib/dex/ui";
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

function listingBasePools(listing: ProtocolPoolListing): HomepagePool[] {
  if (!("pairs" in listing) || !Array.isArray(listing.pairs)) return [];
  return (listing.pairs as BasePoolRow[]).flatMap((row) => {
    const pool = basePool(row);
    return pool ? [pool] : [];
  });
}

async function readBaseListing(): Promise<BaseListing> {
  const ids = dexRegistry.enabledPublicPoolDiscoveries();
  const results = await Promise.allSettled(ids.map((id) => withTimeout(readProtocolPools(id))));
  const pools: HomepagePool[] = [];
  let fetchedAt = new Date(0).toISOString();
  for (const result of results) {
    if (result.status !== "fulfilled" || !result.value) continue;
    const extra = listingBasePools(result.value);
    if (extra.length === 0) continue;
    pools.push(...extra);
    if ("fetchedAt" in result.value && typeof result.value.fetchedAt === "string") fetchedAt = result.value.fetchedAt;
  }
  return { pools, fetchedAt };
}

const cachedBaseListing = unstable_cache(readBaseListing, ["public-pools-base-v1"], {
  revalidate: HOMEPAGE_POOLS_REVALIDATE_SECONDS,
  tags: ["homepage-pools", "public-pools"],
});

async function readAprPayload(pool: HomepagePool): Promise<PoolRangeAprPayload | null> {
  const registryApr = await readProtocolRangeApr(pool.protocol, pool.poolAddress);
  if (registryApr) return registryApr as PoolRangeAprPayload;
  if (uiFor(pool.protocol).rangeApr?.route === "pool") {
    try {
      return await getPoolAprSnapshot(pool.poolAddress);
    } catch {
      return null;
    }
  }
  return null;
}

type AprPublication = { apr_7d: number | null; apr_basis: PublicAprBasis | null };

async function readAprPublications(pools: readonly HomepagePool[]): Promise<Record<string, AprPublication>> {
  const now = Date.now();
  const results = await Promise.allSettled(pools.map(async (pool) => {
    const payload = await readAprPayload(pool);
    return [pool.key, publishPublicApr7d(payload, pool.protocol, now)] as const;
  }));
  const aprByKey: Record<string, AprPublication> = {};
  for (const result of results) {
    if (result.status !== "fulfilled") continue;
    aprByKey[result.value[0]] = result.value[1];
  }
  return aprByKey;
}

const cachedAprPublications = unstable_cache(readAprPublications, ["public-pools-apr-v1"], {
  revalidate: HOMEPAGE_POOLS_REVALIDATE_SECONDS,
  tags: ["homepage-pools", "public-pools"],
});

function mergeListedSnapshot(homepage: HomepagePoolsSnapshot | null, base: BaseListing): HomepagePoolsSnapshot | null {
  if (!homepage && base.pools.length === 0) return null;
  const seen = new Set<string>();
  const pools = [...(homepage?.pools ?? []), ...base.pools].filter((pool) => (seen.has(pool.key) ? false : (seen.add(pool.key), true)));
  const updated = [...(homepage?.updated ?? [])];
  if (base.pools.length > 0) updated.push({ chain: "base", fetchedAt: base.fetchedAt, stale: false });
  return {
    pools,
    apr7d: homepage?.apr7d ?? {},
    ...(homepage?.apr7dDelayed ? { apr7dDelayed: homepage.apr7dDelayed } : {}),
    tokenIcons: homepage?.tokenIcons,
    updated,
  };
}

async function readPublicListedSnapshot(): Promise<HomepagePoolsSnapshot | null> {
  const [homepage, base] = await Promise.all([
    loadHomepagePoolsSnapshot(),
    withTimeout(cachedBaseListing()).catch(() => ({ pools: [], fetchedAt: new Date(0).toISOString() })),
  ]);
  return mergeListedSnapshot(homepage, base);
}

/** Homepage snapshot plus listed Base pools, for `/pools/[slug]`, sitemap, JSON and OG. */
export const loadPublicListedSnapshot = cache(memoizeRequest(readPublicListedSnapshot, () => "public-listed-pools"));

async function readPublicPoolsFeed(): Promise<PublicPoolsFeed | null> {
  const snapshot = await loadPublicListedSnapshot();
  if (!snapshot) return null;
  const pools = listedPublicPools(snapshot.pools);
  const aprByKey = await withTimeout(cachedAprPublications(pools)).catch(() => ({} as Record<string, AprPublication>));
  const updatedAt = snapshot.updated.map((row) => row.fetchedAt).filter(Boolean).sort().at(-1) ?? new Date().toISOString();
  return buildPublicPoolsFeed({ pools: snapshot.pools, aprByKey, updatedAt });
}

/** Cached public feed used by `/api/pools` and pool OG cards. */
export const loadPublicPoolsFeed = cache(memoizeRequest(readPublicPoolsFeed, () => "public-pools-feed"));
