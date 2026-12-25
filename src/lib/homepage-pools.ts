import type { TokenIconMap } from "@/lib/token-icons/map";
import { homepageCopy } from "@/lib/homepage-copy";
import { chainAddressKey } from "@/lib/dex/address-key";
import type { SnapshotSourceTime as HomepageSourceTime } from "@/lib/snapshot-updated";
import { DEFAULT_FILTERS, DEFAULT_SORT, LOW_TVL_USD, meetsMinTvl, selectPools, unsupportedTokenReason, type Apr7dLookup, type PoolChain, type RankGroupLookup, type UnifiedPool } from "@/lib/unified-pools/model";
import { rhcPool, solanaPool, type RhcPoolSummary, type SolanaPoolRow } from "@/lib/unified-pools/rows";

/** The homepage top-5 block shows at most this many pools (LJ, 2026-10-31). */
export const HOMEPAGE_POOL_LIMIT = 5;
/** Top Pools TVL floor in USD (LJ, 2026-10-31): smaller pools are left out before the duplicate rule and the ranking. */
export const HOMEPAGE_MIN_TVL_USD = LOW_TVL_USD;
/** Homepage note for the TVL floor. */
export const HOMEPAGE_MIN_TVL_NOTE = "Pools under $5k TVL are not shown.";
/** Homepage top-5 heading (PR-c). English values, re-exported from the copy module. */
export const TOP_POOLS_TITLE = homepageCopy("en").topPools.title;
/** Stable homepage anchor for the top-5 block (hero "See pools" and in-page #pools links). */
export const TOP_POOLS_ANCHOR_ID = "pools";
/** The only place the homepage names the 7d estimated APR (PR-c copy rule). */
export const TOP_POOLS_SUBTITLE = homepageCopy("en").topPools.subtitle;
/** "See all N pools →" on the homepage, where N is the full /pools default-list count. */
export function seeAllPoolsLabel(count: number): string {
  return homepageCopy("en").topPools.seeAll(count);
}

/** A Solana row from `/api/rwa-pairs` (or its saved snapshot). */
export type HomepageSolanaRow = SolanaPoolRow & { wrapKind?: string };

/** One homepage row: the `/pools` pool shape (either chain), built by the same `solanaPool` / `rhcPool`. */
export type HomepagePool = UnifiedPool;

export { updatedLabel, utcMinuteLabel, type SnapshotSourceTime as HomepageSourceTime } from "@/lib/snapshot-updated";

/**
 * Server snapshot for the homepage table. `pools` are all candidate pools of both chains (before the duplicate rule),
 * `apr7d` the estimated highest range APR (7-day) per pool key from the same saved APR snapshots `/pools`
 * reads, so the server HTML lists the same top pools; `homepageRows` picks the top 5.
 */
export type HomepagePoolsSnapshot = {
  pools: HomepagePool[];
  apr7d: Record<string, number>;
  /** Pool keys whose ready 7d APR is past the 26h freshness window (still shown, labelled delayed, until 48h). */
  apr7dDelayed?: Record<string, true>;
  tokenIcons?: TokenIconMap;
  updated: HomepageSourceTime[];
};

/**
 * Both chains' candidate pools in one list, built as `/pools` builds them (each pool once), without the pools
 * whose tokens we do not support yet (`unsupportedTokenReason`): the homepage lists only pools a visitor can open, the
 * same rule as the stock cards (Sophie, 2026-11-10). `/pools` still lists them, greyed with the reason.
 */
export function buildHomepagePools(input: {
  solana?: readonly HomepageSolanaRow[] | null;
  rhc?: readonly RhcPoolSummary[] | null;
}): HomepagePool[] {
  const seen = new Set<string>();
  return [
    ...(input.solana ?? []).map(solanaPool),
    ...(input.rhc ?? []).map(rhcPool).filter((pool): pool is HomepagePool => pool !== null),
  ].filter((pool) => !unsupportedTokenReason(pool) && (seen.has(pool.key) ? false : (seen.add(pool.key), true)));
}

/** `/pools`'s default view: no filters, "Hide duplicate pools" on, sorted by Est. APR · 7d (high to low). */
const RWA_PAIRS_DEFAULT_SELECT = { filters: DEFAULT_FILTERS, hideDuplicates: true, sort: DEFAULT_SORT } as const;

/** The homepage's selection: `/pools`' default view with the homepage TVL floor as its TVL filter. */
const HOMEPAGE_SELECT = {
  ...RWA_PAIRS_DEFAULT_SELECT,
  filters: { ...DEFAULT_FILTERS, minTvl: HOMEPAGE_MIN_TVL_USD },
} as const;

/** Pools that pass the homepage TVL floor (the only ones whose 7-day APR the homepage needs). */
export const homepageCandidates = <T extends UnifiedPool>(pools: readonly T[]): T[] =>
  pools.filter((pool) => meetsMinTvl(pool, HOMEPAGE_MIN_TVL_USD));

/**
 * Every pool in `/pools`'s default order, through the same `selectPools`: one pool per chain and token pair
 * (LJ's rule: the highest estimated 7-day APR wins), both chains merged, by 7-day APR from high to low (pools without
 * one last, ties by TVL).
 */
export function rwaPairsDefaultOrder<T extends UnifiedPool>(pools: readonly T[], apr7d: Apr7dLookup, group?: RankGroupLookup): T[] {
  return selectPools(pools, { ...RWA_PAIRS_DEFAULT_SELECT, apr7d, group }).pools as T[];
}

/** True when the lookup has a finite 7-day APR for this pool (0 counts; missing does not). */
const hasFiniteApr7d = (pool: UnifiedPool, apr7d: Apr7dLookup): boolean => {
  const value = apr7d(pool);
  return typeof value === "number" && Number.isFinite(value);
};

/**
 * Top pools rows: TVL ≥ HOMEPAGE_MIN_TVL_USD, then one pool per chain and token pair (highest 7-day APR wins),
 * then only pools with a finite 7-day APR, ranked by that APR across both chains (ties as `selectPools` already
 * breaks them). Pools with no 7-day APR are excluded from the top 5 rather than ranked last into a slot, because
 * the block is "ranked by 7d estimated APR". The full /pools list still ranks those pools last.
 * Fewer than 5 rows when fewer pools qualify. A shared `?pool=` link does not reserve a slot.
 */
export function homepageRows<T extends UnifiedPool>(pools: readonly T[], apr7d: Apr7dLookup, group?: RankGroupLookup): T[] {
  const ranked = selectPools(pools, { ...HOMEPAGE_SELECT, apr7d, group }).pools as T[];
  return ranked.filter((pool) => hasFiniteApr7d(pool, apr7d)).slice(0, HOMEPAGE_POOL_LIMIT);
}

/** How many pools the /pools default view shows (no TVL floor, duplicates hidden). Homepage "See all N". */
export function homepageFullListCount(pools: readonly UnifiedPool[], apr7d: Apr7dLookup, group?: RankGroupLookup): number {
  return rwaPairsDefaultOrder(pools, apr7d, group).length;
}

/** `Apr7dLookup` over a `{ poolKey: aprPct }` record (missing key → no 7-day APR). */
export const aprLookupFrom = (apr7d: Readonly<Record<string, number>>): Apr7dLookup =>
  (pool) => (Number.isFinite(apr7d[pool.key]) ? apr7d[pool.key]! : null);

/**
 * True when the snapshot has pools but not a single 7-day APR. That is a failed
 * or empty APR fetch, not "this one pool is too new" (which leaves other keys in
 * `apr7d` and still shows "—" for only the missing pool).
 */
export function snapshotFailedToLoadAprs(snapshot: HomepagePoolsSnapshot | null): boolean {
  return !!snapshot && snapshot.pools.length > 0 && Object.keys(snapshot.apr7d).length === 0;
}

/**
 * Build the `{ poolKey: aprPct }` map from settled APR reads. Throws when every
 * read failed, or when refs were requested but none came back ready, so an empty
 * map is never stored in `unstable_cache` (that would pin "—" on prerendered
 * `/pools/{slug}` pages until the 15-minute window expires).
 */
export function collectedApr7d(
  refs: readonly { key: string }[],
  results: readonly PromiseSettledResult<readonly [string, number] | readonly [string, number, boolean] | null>[],
): Record<string, number> {
  if (refs.length > 0 && results.every((result) => result.status === "rejected")) {
    throw new Error("APR snapshots unavailable");
  }
  const apr7d = Object.fromEntries(results.flatMap((result) => (
    result.status === "fulfilled" && result.value ? [[result.value[0], result.value[1]] as const] : []
  )));
  if (refs.length > 0 && Object.keys(apr7d).length === 0) {
    throw new Error("APR snapshots unavailable");
  }
  return apr7d;
}

/** Ready APRs whose snapshot is past the delayed window, keyed like `apr7d`. */
export function collectedApr7dDelayed(
  results: readonly PromiseSettledResult<readonly [string, number] | readonly [string, number, boolean] | null>[],
): Record<string, true> {
  return Object.fromEntries(results.flatMap((result) => (
    result.status === "fulfilled" && result.value && result.value[2] === true ? [[result.value[0], true] as const] : []
  )));
}


/**
 * Server snapshot for the homepage table: every candidate pool (both chains), their 7-day APRs, only the icons those
 * pools use, and when each chain's saved list was written.
 */
export function toHomepagePoolsSnapshot(input: {
  solana?: { pairs: readonly HomepageSolanaRow[]; tokenIcons?: TokenIconMap; fetchedAt: string; stale: boolean } | null;
  rhc?: { pools: readonly RhcPoolSummary[]; fetchedAt: string; stale: boolean } | null;
  apr7d?: Readonly<Record<string, number>>;
  apr7dDelayed?: Readonly<Record<string, true>>;
}): HomepagePoolsSnapshot {
  const pools = buildHomepagePools({ solana: input.solana?.pairs, rhc: input.rhc?.pools });
  const keys = new Set(pools.map((pool) => pool.key));
  const apr7d = Object.fromEntries(Object.entries(input.apr7d ?? {}).filter(([key, value]) => keys.has(key) && Number.isFinite(value)));
  const apr7dDelayed = Object.fromEntries(
    Object.entries(input.apr7dDelayed ?? {}).filter(([key, delayed]) => delayed === true && key in apr7d),
  ) as Record<string, true>;
  const mints = (chain: PoolChain) => new Set(pools.filter((row) => row.chain === chain)
    .flatMap((row) => [row.mintA, row.mintB].map((mint) => chainAddressKey(chain, mint))));
  const icons = input.solana?.tokenIcons;
  const solanaMints = mints("solana"), rhcMints = mints("robinhood");
  const tokenIcons = icons
    ? {
        solana: Object.fromEntries(Object.entries(icons.solana ?? {}).filter(([mint]) => solanaMints.has(mint))),
        robinhood: Object.fromEntries(Object.entries(icons.robinhood ?? {}).filter(([address]) => rhcMints.has(address.toLowerCase()))),
      }
    : undefined;
  const updated: HomepageSourceTime[] = [];
  if (input.solana) updated.push({ chain: "solana", fetchedAt: input.solana.fetchedAt, stale: input.solana.stale });
  if (input.rhc) updated.push({ chain: "robinhood", fetchedAt: input.rhc.fetchedAt, stale: input.rhc.stale });
  return { pools, apr7d, ...(Object.keys(apr7dDelayed).length ? { apr7dDelayed } : {}), tokenIcons, updated };
}

/** The `/pools` APR formatter: "—" when missing, "<0.01%" for a real but tiny APR, otherwise two decimals. */
export { formatAprPct } from "@/lib/apr-labels/format-apr";
