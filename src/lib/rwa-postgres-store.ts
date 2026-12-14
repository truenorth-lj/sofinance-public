import { UNIV4_RHC_ALLOWLISTED_POOLS } from "@sofinance/engine/protocols/uniswap-v4/constants";
import "server-only";
import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { and, asc, between, eq, gt, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import * as schema from "../db/schema";
import { assertRwaDatabaseIdentity } from "./rwa-database";
export { createRwaDatabase } from "./rwa-database";
import { getRwaConfig } from "./config/rwa-env";
import { taipeiDay, taipeiDayWindowEnd, validateHistoryRange, volumeWindowEnd } from "./rwa-daily";
import { DEFAULT_PROTOCOL } from "@sofinance/engine/protocols/types";
import { sortPairs, type DiscoverRwaPairsResult, type RwaPairRow } from "./rwa-pairs";
import { pickHighestAprPreset } from "./range-apr/preset-list";
import { RWA_PAIRS_STALE_MS, aprSnapshotDelayed } from "./rwa-freshness";
import {
  ALGORITHM_VERSION, FEED_KEY, FEED_KEY_RHC, PAIRING_VERSION, RwaStoreError, SOLANA_FEED_PROTOCOL, storeRequestSchema,
  type SnapshotPairs, type SolanaFeedKey,
  type AprWrite, type DiscoveryWrite, type Lease, type RwaStore, type SnapshotApr, type StoreRequest, type StoreOperation, type RhcRosterRow, type StoredProfile, type StoreResultMap, type StoreHandlers,
} from "./rwa-store-types";

import { tokenIconMap, type TokenIconRow } from "./token-icons/map";
import { logSafeError } from "./safe-error-log";

const { backgroundJobState: job, rwaFeedState: feed, rwaPoolLatest: pool,
  rwaAprLatest: apr, rwaAprDaily: daily, rwaTokenIcon: tokenIcon, rwaMeteoraTvlDaily: meteoraTvl } = schema;

/** Postgres undefined_table / undefined_column: `drizzle/0002_token-icons.sql` not applied yet. */
export function isMissingRelation(error: unknown): boolean {
  for (let e = error, depth = 0; e && typeof e === "object" && depth < 4; e = (e as { cause?: unknown }).cause, depth++) {
    const code = (e as { code?: unknown }).code;
    if (code === "42P01" || code === "42703") return true;
  }
  return false;
}

/** Runs the icon query; a missing table/column (or any read error) yields no rows instead of failing the caller. */
export async function tolerantTokenIcons(query: () => Promise<TokenIconRow[]>): Promise<TokenIconRow[]> {
  try {
    return await query();
  } catch (error) {
    if (!isMissingRelation(error)) logSafeError("[rwa] token icons unreadable; using fallback icons", error);
    return [];
  }
}
type Database = PostgresJsDatabase<typeof schema>;
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
const nowSql = sql`clock_timestamp()`;
const POOL_UPDATE_KEYS = ["mintA", "mintB", "symbolA", "symbolB", "tvlUsd", "volume24hUsd", "fees24hUsd", "feeRate",
  "poolFeeAprPct", "details", "sourcePage", "lastSeenGeneration", "metricsObservedAt"] as const;
/** Solana discovery rows also (re)state their protocol: the feed's, so a Meteora row is never stored as Raydium. */
const SOLANA_POOL_UPDATE_KEYS = ["protocol", ...POOL_UPDATE_KEYS] as const;
const RHC_POOL_UPDATE_KEYS = ["chain", "protocol", ...POOL_UPDATE_KEYS] as const;
/** Rows per multi-row upsert: far below Postgres' 65,535 bind-parameter limit at ~15 columns per row. */
const POOL_UPSERT_CHUNK = 500;

type PoolInsert = typeof pool.$inferInsert;
type PoolUpdateKey = Exclude<keyof PoolInsert, "poolAddress" | "feedKey" | "firstSeenAt" | "lastSeenAt">;

/**
 * Upsert many rwa_pool_latest rows in one statement per chunk (was one INSERT per pool: Sentry N+1). On conflict each
 * row takes its own new values via EXCLUDED.<column>, for exactly the columns the per-row upsert used to set.
 */
async function upsertPools(tx: Pick<PostgresJsDatabase<typeof schema>, "insert">, rows: PoolInsert[], updateKeys: readonly PoolUpdateKey[],
  ownFeedKey?: string) {
  const set = Object.fromEntries(updateKeys.map((key) => [key, sql.raw(`excluded."${pool[key].name}"`)])) as Partial<Record<PoolUpdateKey, unknown>>;
  for (let start = 0; start < rows.length; start += POOL_UPSERT_CHUNK) {
    await tx.insert(pool).values(rows.slice(start, start + POOL_UPSERT_CHUNK))
      .onConflictDoUpdate({ target: pool.poolAddress, set: { ...set, lastSeenAt: nowSql } as never,
        ...(ownFeedKey ? { setWhere: eq(pool.feedKey, ownFeedKey) } : {}) });
  }
}
const iso = (value: string) => new Date(value).toISOString();
const interval = (ms: number) => sql`(${ms}::integer * interval '1 millisecond')`;
// The scheduler probes on wall-clock boundaries (default every 15 minutes) while a
// job's next due time is lastStartedAt + cadence, a few ms after the boundary. A
// small grace keeps a 15-minute job from slipping to every other probe.
const DUE_GRACE = sql`interval '60 seconds'`;
const leaseWhere = (lease: Lease) => and(eq(job.jobKey, lease.job),
  eq(job.leaseOwner, lease.owner), eq(job.leaseEpoch, lease.epoch));


function pair(row: typeof pool.$inferSelect): RwaPairRow {
  // Rows persisted before the protocol field existed are Raydium CLMM pools.
  return { protocol: DEFAULT_PROTOCOL, ...row.details, poolAddress: row.poolAddress, mintA: row.mintA, mintB: row.mintB,
    symbolA: row.symbolA, symbolB: row.symbolB, tvlUsd: row.tvlUsd,
    volume24hUsd: row.volume24hUsd, fees24hUsd: row.fees24hUsd, feeRate: row.feeRate,
    estimatedFeeAprPct: row.poolFeeAprPct } as RwaPairRow;
}

/** Queue key of the APR cron: latest of the saved snapshot and the last attempt (NULL = never refreshed). */
const refreshedAtSql = sql<string | null>`GREATEST(${apr.payloadSnapshotAt},${apr.lastAttemptAt})`;

export class PostgresRwaStore implements RwaStore {
  private readonly orm: Database;
  constructor(public readonly db: postgres.Sql, private readonly clock: () => number = Date.now) {
    this.orm = drizzle(db, { schema });
  }

  /** Keep the lease row locked through commit; expiry checks fence every write. */
  private async guarded<T>(lease: Lease, work: (tx: Transaction) => Promise<T>): Promise<T> {
    return this.orm.transaction(async (tx) => {
      await tx.execute(sql`SET LOCAL transaction_timeout = '8s'`);
      const valid = async () => (await tx.select({ key: job.jobKey }).from(job)
        .where(and(leaseWhere(lease), gt(job.leaseExpiresAt, nowSql))).for("update")).length > 0;
      if (!(await valid())) throw new RwaStoreError("LEASE_LOST");
      const result = await work(tx);
      if (!(await valid())) throw new RwaStoreError("LEASE_LOST");
      return result;
    });
  }

  async request<K extends StoreOperation>(raw: StoreRequest<K>): Promise<StoreResultMap[K]> {
    // Zod validates/defaults fields and preserves the discriminator; it cannot infer generic K.
    const input = storeRequestSchema.parse(raw) as StoreRequest<K>;
    await assertRwaDatabaseIdentity(this.db);
    return this.handlers[input.op](input);
  }

  private readonly handlers: StoreHandlers = {
    pairs: input => this.readPairs(input.minTvl, input.maxPages, input.sortBy, input.feedKeys ?? [FEED_KEY]),
    apr: input => this.readApr(input.poolId),
    history: async input => {
      validateHistoryRange(input.from, input.to);
      const rows = await this.orm.select().from(daily).where(and(eq(daily.poolAddress, input.poolId),
        between(daily.snapshotDate, input.from, input.to))).orderBy(asc(daily.snapshotDate));
      return { poolId: input.poolId, timezone: "Asia/Taipei", points: rows.map((row) => ({
        date: row.snapshotDate, capturedAt: row.capturedAt ? iso(row.capturedAt) : null,
        status: row.status, poolFeeAprPct: row.poolFeeAprPct, tvlUsd: row.tvlUsd, highestRangeAprPct: row.highestRangeAprPct,
        highestRangeId: row.highestRangeId, presets: row.presets, referenceCapitalUsd: row.referenceCapitalUsd,
        algorithmVersion: row.algorithmVersion, sample: row.sample, reason: row.failureReason,
      })) };
    },
    activePools: async input => {
      const rows = await this.orm.select({ pool, profile: apr.profileCache, refreshedAt: refreshedAtSql }).from(pool)
        .innerJoin(feed, and(eq(feed.feedKey, pool.feedKey), eq(feed.generationId, pool.lastSeenGeneration)))
        .leftJoin(apr, eq(apr.poolAddress, pool.poolAddress)).where(inArray(feed.feedKey, [...(input.feedKeys ?? [FEED_KEY])]))
        .orderBy(asc(pool.poolAddress));
      return rows.map((row) => ({ pair: pair(row.pool), metricsObservedAt: iso(row.pool.metricsObservedAt), profile: row.profile,
        refreshedAt: row.refreshedAt ? iso(row.refreshedAt) : null }));
    },
    claim: async input => {
      const owner = randomUUID();
      const rows = await this.orm.transaction(async (tx) => {
        await tx.insert(job).values({ jobKey: input.job }).onConflictDoNothing();
        return tx.update(job).set({ leaseOwner: owner, leaseEpoch: sql`${job.leaseEpoch}+1`,
          leaseExpiresAt: sql`${nowSql}+${interval(getRwaConfig().leaseMs)}`,
          lastStartedAt: nowSql, lastStatus: "running" })
          .where(and(eq(job.jobKey, input.job), or(isNull(job.leaseOwner), lte(job.leaseExpiresAt, nowSql)),
            input.force ? sql`true` : or(isNull(job.nextDueAt), lte(job.nextDueAt, sql`${nowSql}+${DUE_GRACE}`))))
          .returning({ epoch: job.leaseEpoch });
      });
      return rows.length ? { job: input.job, owner, epoch: rows[0]!.epoch } : null;
    },
    renew: input => this.guarded(input.lease, async (tx) => {
      await tx.update(job).set({ leaseExpiresAt: sql`${nowSql}+${interval(getRwaConfig().leaseMs)}` })
        .where(eq(job.jobKey, input.lease.job));
      return true;
    }),
    finish: input => this.guarded(input.lease, async (tx) => {
      const config = getRwaConfig();
      // Discovery has its own cadence. The shared APR job and the Base-only job share `aprIntervalMs`.
      const cadence = input.lease.job === "rwa-discovery" ? config.discoveryIntervalMs : config.aprIntervalMs;
      // A "partial" run the job does not call a failure (APR: time budget only, no 429 / error) still counts as a
      // success: it resets `consecutive_failures` and sets `last_success_at`. `last_status` keeps "partial".
      const failed = input.failure ?? input.outcome !== "ok";
      await tx.update(job).set({ lastCompletedAt: nowSql,
        lastSuccessAt: failed ? job.lastSuccessAt : nowSql,
        nextDueAt: sql`GREATEST(${nowSql}+interval '10 seconds', ${job.lastStartedAt}+${interval(input.outcome === "error" ? Math.min(cadence, 300_000) : cadence)})`,
        lastStatus: input.outcome, consecutiveFailures: failed ? sql`${job.consecutiveFailures}+1` : 0,
        lastDurationMs: sql`GREATEST(0,round(extract(epoch FROM(${nowSql}-${job.lastStartedAt}))*1000)::integer)`,
        lastError: input.issues.length ? { issues: input.issues } : null,
        lastSummary: { processed: input.processed, issueCount: input.issues.length },
      }).where(eq(job.jobKey, input.lease.job));
      return true;
    }).then(async (result) => {
      // Release only the same epoch after the final expiry check, never a replacement lease.
      await this.orm.update(job).set({ leaseOwner: null, leaseExpiresAt: null }).where(leaseWhere(input.lease));
      return result;
    }),
    publishDiscovery: input => this.publish(input.lease, input.data),
    prepareDaily: input => this.prepareDaily(input.lease, input.includeRhc ?? true, input.feedKeys ?? [FEED_KEY]),
    saveApr: input => this.saveApr(input.lease, input.data),
    saveTokenIcons: input => this.saveTokenIcons(input.lease, input.data),
    meteoraTvlDay: input => this.meteoraTvlRead(async () => ({ pools: (await this.orm.select({ poolId: meteoraTvl.poolAddress })
      .from(meteoraTvl).where(eq(meteoraTvl.snapshotDate, input.date))).map((row) => row.poolId) })),
    saveMeteoraTvl: input => this.saveMeteoraTvl(input.lease, input.data),
    meteoraTvlHistory: input => this.meteoraTvlRead(async () => ({ points: (await this.orm
      .select({ date: meteoraTvl.snapshotDate, tvlUsd: meteoraTvl.tvlUsd }).from(meteoraTvl)
      .where(and(eq(meteoraTvl.poolAddress, input.poolId), between(meteoraTvl.snapshotDate, input.from, input.to)))
      .orderBy(asc(meteoraTvl.snapshotDate))).map((row) => ({ date: String(row.date), tvlUsd: Number(row.tvlUsd) })) })),
    ensureRhcRoster: input => this.ensureRhcRoster(input.lease, input.data as RhcRosterRow[]),
    rhcPools: () => this.readRhcPools(),
  };

  /**
   * The published pairs of the given Solana feeds (Raydium first). The Raydium feed is the primary: it must be
   * published and sets the summary, page coverage and freshness, exactly as with one feed. A secondary feed (Meteora)
   * adds its rows when it has published a generation and is skipped otherwise; it has no pages (every row page 1).
   */
  private async readPairs(minTvl: number, maxPages: number, sortBy: "estimatedFeeApr" | "tvl" | "volume24h",
    feedKeys: readonly SolanaFeedKey[]): Promise<SnapshotPairs> {
    // One statement gives feeds and pools the same MVCC snapshot during generation publication.
    const rows = await this.orm.select({ feed, pool }).from(feed).leftJoin(pool, and(
      eq(pool.feedKey, feed.feedKey), eq(pool.lastSeenGeneration, feed.generationId),
      lte(pool.sourcePage, maxPages), sql`COALESCE(${pool.tvlUsd},0)>=${minTvl}`,
    )).where(inArray(feed.feedKey, [...feedKeys]));
    const state = rows.find((row) => row.feed.feedKey === FEED_KEY)?.feed;
    if (!state?.generationId || !state.publishedAt) throw new RwaStoreError("SNAPSHOT_UNAVAILABLE");
    if (maxPages > state.scanMaxPages) throw new RwaStoreError("SNAPSHOT_COVERAGE_UNAVAILABLE");
    const published = iso(state.publishedAt), ageMs = this.clock() - Date.parse(published);
    const pages = Math.min(maxPages, state.pagesFetched);
    const live = rows.filter((row) => row.feed.generationId && row.feed.publishedAt);
    const result: SnapshotPairs = { ...(state.summary as Omit<DiscoverRwaPairsResult, "pairs">),
      pairs: sortPairs(live.flatMap((row) => row.pool ? [pair(row.pool)] : []), sortBy),
      pagesFetched: pages, scannedPools: state.pagePoolCounts.slice(0, pages).reduce((sum, n) => sum + n, 0),
      fetchedAt: published, cachedAt: published, stale: ageMs > RWA_PAIRS_STALE_MS, ageSeconds: Math.floor(ageMs / 1000),
      freshness: { snapshotAt: published, stale: ageMs > RWA_PAIRS_STALE_MS },
      tokenIcons: tokenIconMap(await this.readTokenIcons()) };
    if (feedKeys.length > 1) {
      const feeds: NonNullable<SnapshotPairs["feeds"]> = {};
      for (const key of feedKeys) {
        const own = live.filter((row) => row.feed.feedKey === key);
        if (!own.length) continue;
        const at = iso(own[0]!.feed.publishedAt!);
        feeds[key] = { publishedAt: at, stale: this.clock() - Date.parse(at) > RWA_PAIRS_STALE_MS,
          pools: own.filter((row) => row.pool).length };
      }
      result.feeds = feeds;
    }
    return result;
  }

  /**
   * Stored icons, or none when the table is missing (migration 0002 not applied), empty, or unreadable: icons are
   * cosmetic, so this never fails the pairs read. `tokenIconMap` then fills in the manual list, and the cards fall
   * back to the Raydium icon path and finally the letter avatar.
   */
  private readTokenIcons(): Promise<TokenIconRow[]> {
    return tolerantTokenIcons(() => this.orm.select({ chain: tokenIcon.chain, address: tokenIcon.address,
      image: tokenIcon.image, source: tokenIcon.source }).from(tokenIcon));
  }


  /** Seed the RHC feed + allowlisted pool rows so APR snapshots can FK to them. */
  /**
   * Upsert the allowlisted RHC pools into `rwa_pool_latest` (feed `uniswap-v4-rhc-v1`) with the cron's pool
   * summaries (TVL / 24h volume / hook fee / checks), and return each pool's saved price-history profile so the
   * cron can skip OHLCV calls it does not need.
   */
  private async ensureRhcRoster(lease: Lease, rows: RhcRosterRow[]): Promise<StoreResultMap["ensureRhcRoster"]> {
    if (lease.job !== "rwa-apr-refresh") throw new RwaStoreError("INVALID_JOB");
    const allowed = new Map(UNIV4_RHC_ALLOWLISTED_POOLS.map((spec) => [spec.poolId.toLowerCase(), spec]));
    if (rows.some((row) => !allowed.has(row.poolId.toLowerCase()))) throw new RwaStoreError("INVALID_RHC_ROSTER");
    const generation = "00000000-0000-4000-8000-0000000000a1";
    return this.guarded(lease, async (tx) => {
      await tx.insert(feed).values({
        feedKey: FEED_KEY_RHC, pairingRuleVersion: "uniswap-v4-rhc-allowlist-v1",
        generationId: generation, scanMaxPages: 1, pagesFetched: 1,
        scannedPools: rows.length, pagePoolCounts: [rows.length],
        publishedAt: nowSql as unknown as string,
        summary: { source: "allowlist", pairingRuleSummary: "StablePairHook allowlist", estimatedFeeAprLabel: "Estimated" },
      }).onConflictDoUpdate({
        target: feed.feedKey,
        set: {
          generationId: generation, scannedPools: rows.length, pagePoolCounts: [rows.length],
          publishedAt: nowSql as unknown as string, pairingRuleVersion: "uniswap-v4-rhc-allowlist-v1",
        },
      });
      // Keyed by pool address: one statement cannot upsert the same row twice (last one wins, as the old loop did).
      const roster = new Map<string, PoolInsert>();
      for (const row of rows) {
        const spec = allowed.get(row.poolId.toLowerCase())!;
        const market = row.summary.estimatedApr;
        const values = {
          chain: "robinhood" as const, protocol: "uniswap-v4-rhc" as const,
          mintA: spec.currency0.address.toLowerCase(), mintB: spec.currency1.address.toLowerCase(),
          symbolA: spec.currency0.symbol, symbolB: spec.currency1.symbol,
          tvlUsd: market?.tvlUsd ?? null, volume24hUsd: market?.volume24hUsd ?? null,
          fees24hUsd: market ? market.volume24hUsd * market.feeRatePct / 100 : null,
          feeRate: market ? market.feeRatePct / 100 : null, poolFeeAprPct: market?.estimatedPoolFeeAprPct ?? null,
          details: row.summary as unknown as Record<string, unknown>, sourcePage: 1, lastSeenGeneration: generation,
          metricsObservedAt: nowSql as unknown as string,
        };
        roster.set(spec.poolId.toLowerCase(), { poolAddress: spec.poolId.toLowerCase(), feedKey: FEED_KEY_RHC, ...values });
      }
      await upsertPools(tx, [...roster.values()], RHC_POOL_UPDATE_KEYS);
      const saved = await tx.select({ poolAddress: apr.poolAddress, profile: apr.profileCache, refreshedAt: refreshedAtSql }).from(apr)
        .where(inArray(apr.poolAddress, rows.map((row) => row.poolId.toLowerCase())));
      const profiles = Object.fromEntries(rows.map((row) => [row.poolId.toLowerCase(), null])) as Record<string, StoredProfile | null>;
      const refreshedAt = Object.fromEntries(rows.map((row) => [row.poolId.toLowerCase(), null])) as Record<string, string | null>;
      for (const row of saved) {
        profiles[row.poolAddress] = row.profile ?? null;
        refreshedAt[row.poolAddress] = row.refreshedAt ? iso(row.refreshedAt) : null;
      }
      return { pools: rows.length, profiles, refreshedAt };
    });
  }

  /** The RHC pool summaries the cron saved last (allowlist order). Never touches RPC or indexers. */
  private async readRhcPools(): Promise<StoreResultMap["rhcPools"]> {
    const rows = await this.orm.select({ pool }).from(pool).innerJoin(feed, and(eq(feed.feedKey, pool.feedKey),
      eq(feed.generationId, pool.lastSeenGeneration))).where(eq(feed.feedKey, FEED_KEY_RHC));
    if (!rows.length) throw new RwaStoreError("SNAPSHOT_UNAVAILABLE");
    const order = new Map(UNIV4_RHC_ALLOWLISTED_POOLS.map((spec, index) => [spec.poolId.toLowerCase(), index]));
    const sorted = rows.map((row) => row.pool).filter((row) => order.has(row.poolAddress))
      .sort((a, b) => order.get(a.poolAddress)! - order.get(b.poolAddress)!);
    const observed = sorted.map((row) => Date.parse(iso(row.metricsObservedAt))).filter(Number.isFinite);
    const oldest = observed.length ? Math.min(...observed) : NaN;
    return {
      pools: sorted.map((row) => row.details as unknown as RhcRosterRow["summary"]),
      observedAt: Number.isFinite(oldest) ? new Date(oldest).toISOString() : null,
      stale: !Number.isFinite(oldest) || this.clock() - oldest > RWA_PAIRS_STALE_MS,
    };
  }

  /** Upsert icon links found by the daily discovery job; rows already passed the `ICON_HOSTS` check in the schema. */
  private async saveTokenIcons(lease: Lease, rows: TokenIconRow[]) {
    if (!rows.length) return { saved: 0 };
    try {
      return await this.guarded(lease, async (tx) => {
        await tx.insert(tokenIcon).values(rows.map((row) => ({ ...row, updatedAt: sql`clock_timestamp()` as unknown as string })))
          .onConflictDoUpdate({ target: [tokenIcon.chain, tokenIcon.address],
            set: { image: sql`excluded.image`, source: sql`excluded.source`, updatedAt: sql`clock_timestamp()` } });
        return { saved: rows.length };
      });
    } catch (error) {
      if (isMissingRelation(error)) throw new RwaStoreError("TOKEN_ICONS_UNAVAILABLE");
      throw error;
    }
  }

  /** Meteora daily TVL reads: a missing table (migration 0004 not applied) is a plain store error the callers report. */
  private async meteoraTvlRead<T>(query: () => Promise<T>): Promise<T> {
    try {
      return await query();
    } catch (error) {
      if (isMissingRelation(error)) throw new RwaStoreError("METEORA_TVL_UNAVAILABLE");
      throw error;
    }
  }

  /** The first APR refresh of a UTC day stores each Meteora pool's TVL; a row already there for that day is kept. */
  private async saveMeteoraTvl(lease: Lease, data: { date: string; rows: { poolId: string; tvlUsd: number }[] }) {
    try {
      return await this.guarded(lease, async (tx) => {
        const written = await tx.insert(meteoraTvl)
          .values(data.rows.map((row) => ({ poolAddress: row.poolId, snapshotDate: data.date, tvlUsd: row.tvlUsd })))
          .onConflictDoNothing({ target: [meteoraTvl.poolAddress, meteoraTvl.snapshotDate] })
          .returning({ poolId: meteoraTvl.poolAddress });
        return { saved: written.length };
      });
    } catch (error) {
      if (isMissingRelation(error)) throw new RwaStoreError("METEORA_TVL_UNAVAILABLE");
      throw error;
    }
  }

  private async readApr(poolId: string): Promise<SnapshotApr> {
    const rows = await this.orm.select({ apr }).from(pool).leftJoin(apr, eq(apr.poolAddress, pool.poolAddress))
      .where(eq(pool.poolAddress, poolId));
    if (!rows.length) throw new RwaStoreError("POOL_NOT_TRACKED");
    const row = rows[0]!.apr;
    if (!row?.payload || !row.payloadSnapshotAt) throw new RwaStoreError("SNAPSHOT_UNAVAILABLE");
    const chain = iso(row.chainObservedAt ?? row.payloadSnapshotAt), volume = iso(row.volumeObservedAt ?? row.payloadSnapshotAt);
    return { ...row.payload, freshness: { snapshotAt: iso(row.payloadSnapshotAt), chainObservedAt: chain,
      economicsObservedAt: row.economicsObservedAt ? iso(row.economicsObservedAt) : undefined,
      volumeObservedAt: volume, stale: aprSnapshotDelayed({ chainObservedAt: chain, volumeObservedAt: volume,
        windowEndUtc: row.payload.sample.windowEndUtc, priceHistoryStale: row.payload.sample.priceHistoryStale }, this.clock()),
      lastAttemptStatus: row.lastAttemptStatus } };
  }

  /**
   * Replace one Solana feed's generation (Raydium unless `data.feedKey` says otherwise). Only that feed's state row
   * and its pools change: another feed's last generation stays published even when this one fails.
   */
  private async publish(lease: Lease, data: DiscoveryWrite) {
    const feedKey = data.feedKey ?? FEED_KEY, protocol = SOLANA_FEED_PROTOCOL[feedKey];
    if (lease.job !== "rwa-discovery" || data.pageCounts.length !== data.result.pagesFetched ||
      data.pageCounts.reduce((a, b) => a + b, 0) !== data.result.scannedPools ||
      new Set(data.result.pairs.map((p) => p.poolAddress)).size !== data.result.pairs.length)
      throw new RwaStoreError("INVALID_DISCOVERY");
    const generation = randomUUID();
    return this.guarded(lease, async (tx) => {
      await tx.insert(feed).values({ feedKey, pairingRuleVersion: PAIRING_VERSION }).onConflictDoNothing();
      const rows: PoolInsert[] = [];
      for (const row of data.result.pairs) {
        const page = data.sourcePages[row.poolAddress], observed = data.poolObservedAt[row.poolAddress];
        if (!page || page > data.result.pagesFetched || !observed) throw new RwaStoreError("INVALID_DISCOVERY");
        const values = { mintA: row.mintA, mintB: row.mintB, symbolA: row.symbolA, symbolB: row.symbolB,
          tvlUsd: row.tvlUsd, volume24hUsd: row.volume24hUsd, fees24hUsd: row.fees24hUsd,
          feeRate: row.feeRate, poolFeeAprPct: row.estimatedFeeAprPct, details: row, sourcePage: page,
          lastSeenGeneration: generation, metricsObservedAt: observed };
        rows.push({ poolAddress: row.poolAddress, feedKey, chain: "solana", protocol, ...values });
      }
      // A pool address another feed already owns is not taken over (its row keeps that feed and generation).
      await upsertPools(tx, rows, SOLANA_POOL_UPDATE_KEYS, feedKey);
      await tx.update(feed).set({ generationId: generation, scanMaxPages: getRwaConfig().maxPages,
        pagesFetched: data.result.pagesFetched, scannedPools: data.result.scannedPools, pagePoolCounts: data.pageCounts,
        publishedAt: data.result.fetchedAt, qualificationObservedAt: data.qualificationObservedAt,
        pairingRuleVersion: PAIRING_VERSION, summary: { source: data.result.source,
          pairingRuleSummary: data.result.pairingRuleSummary, estimatedFeeAprLabel: data.result.estimatedFeeAprLabel,
          ...(data.result.scanStats ? { scanStats: data.result.scanStats } : {}) },
      }).where(eq(feed.feedKey, feedKey));
      return { generation, pools: data.result.pairs.length };
    });
  }

  /**
   * Today's (Taipei) pending history rows for the active pools (current generation) of both feeds, one per pool
   * (primary key pool + date, ON CONFLICT DO NOTHING: idempotent across the day's runs), optionally for one pool.
   * Every active pool gets a row every day the cron runs: without a successful update it ends `missing` /
   * `failed` / `degraded`, so the history has no silent gaps.
   */
  private async seedDaily(tx: Transaction, day: { date: string; start: number }, poolId?: string, includeRhc = true,
    solanaFeeds: readonly string[] = [FEED_KEY]) {
    const feeds = [...solanaFeeds, ...(includeRhc ? [FEED_KEY_RHC] : [])];
    await tx.execute(sql`INSERT INTO ${daily}
      (pool_address,chain,protocol,snapshot_date,scheduled_for,mint_a,mint_b,symbol_a,symbol_b,
       tvl_usd,volume_24h_usd,fees_24h_usd,pool_fee_apr_pct,pool_metrics_observed_at,algorithm_version)
      SELECT ${pool.poolAddress},${pool.chain},${pool.protocol},${day.date}::date,${new Date(day.start).toISOString()}::timestamptz,
        ${pool.mintA},${pool.mintB},${pool.symbolA},${pool.symbolB},${pool.tvlUsd},
        ${pool.volume24hUsd},${pool.fees24hUsd},${pool.poolFeeAprPct},${pool.metricsObservedAt},${ALGORITHM_VERSION}
      FROM ${pool} JOIN ${feed} ON ${feed.feedKey}=${pool.feedKey} AND ${feed.generationId}=${pool.lastSeenGeneration}
      WHERE ${feed.feedKey} IN (${sql.join(feeds.map((key) => sql`${key}`), sql`,`)}) ${poolId ? sql`AND ${pool.poolAddress}=${poolId}` : sql``}
      ON CONFLICT DO NOTHING`);
  }

  /**
   * Once per run, before the APR queue: finalize earlier days' rows that never got a successful update
   * (failed / degraded / missing, value NULL) and seed today's pending rows. A row turns `ok` on the pool's first
   * successful update of the Taipei day (`saveApr`), whichever 4-hourly run that is; there is no capture window.
   */
  private async prepareDaily(lease: Lease, includeRhc: boolean, solanaFeeds: readonly SolanaFeedKey[]) {
    if (lease.job !== "rwa-apr-refresh") throw new RwaStoreError("INVALID_JOB");
    const day = taipeiDay(this.clock());
    return this.guarded(lease, async (tx) => {
      await tx.update(daily).set({ status: sql`CASE WHEN ${daily.failureReason} LIKE 'degraded:%' THEN 'degraded'
        WHEN ${daily.failureReason} IS NOT NULL THEN 'failed' ELSE 'missing' END`, finalizedAt: nowSql })
        .where(and(eq(daily.status, "pending"), sql`${daily.snapshotDate}<${day.date}::date`));
      // RHC rows only when the RHC 7d APR flag is on (otherwise nothing would ever fill them).
      await this.seedDaily(tx, day, undefined, includeRhc, solanaFeeds);
      return { date: day.date };
    });
  }

  private async saveApr(lease: Lease, data: AprWrite): Promise<StoreResultMap["saveApr"]> {
    if (lease.job !== "rwa-apr-refresh" || (data.payload && data.payload.poolId !== data.poolId)) throw new RwaStoreError("INVALID_APR");
    const status = data.payload ? data.payload.sample.degraded ? "degraded" : "ok" : "error";
    return this.guarded(lease, async (tx) => {
      const [old] = await tx.select({ payload: apr.payload, profile: apr.profileCache }).from(apr)
        .where(eq(apr.poolAddress, data.poolId)).for("update");
      const replace = !!data.payload && (!data.payload.sample.degraded || !old?.payload || old.payload.sample.degraded);
      const freshProfile = data.profile && !data.profile.profile.stale && (data.profile.profile.candles?.length ?? 0) > 0;
      const kept = freshProfile ? data.profile : old?.profile ?? data.profile;
      // Fetch bookkeeping is always the latest attempt's, so a failing pool rotates to the back (rhc-apr-refresh).
      const profile = kept && data.profile?.fetchState ? { ...kept, fetchState: data.profile.fetchState } : kept;
      const observed = data.profile?.profile.observedAt;
      const isRhc = /^0x[0-9a-f]{64}$/i.test(data.poolId);
      await tx.insert(apr).values({
        poolAddress: data.poolId, algorithmVersion: ALGORITHM_VERSION, lastAttemptStatus: status,
        ...(isRhc ? { chain: "robinhood", protocol: "uniswap-v4-rhc" }
          : data.protocol && data.protocol !== DEFAULT_PROTOCOL ? { protocol: data.protocol } : {}),
      }).onConflictDoNothing();
      await tx.update(apr).set({ lastAttemptAt: nowSql, lastAttemptStatus: status, lastAttemptIssues: data.issues,
        profileCache: profile }).where(eq(apr.poolAddress, data.poolId));
      if (replace && data.payload) await tx.update(apr).set({ payload: data.payload, payloadSnapshotAt: data.payload.fetchedAt,
        chainObservedAt: data.chainObservedAt, economicsObservedAt: observed?.economics ?? data.profile?.observedAt ?? null,
        volumeObservedAt: observed?.hourly ?? data.profile?.observedAt ?? null, algorithmVersion: ALGORITHM_VERSION,
        referenceCapitalUsd: data.payload.referenceCapitalUsd, payloadSchemaVersion: 1 }).where(eq(apr.poolAddress, data.poolId));
      const day = taipeiDay(this.clock());
      const winner = data.payload && !data.payload.sample.degraded ? pickHighestAprPreset(data.payload.presets) : null;
      // A successful update today: an ok estimate from fresh price history of the current UTC volume window and
      // chain state read today (Taipei).
      const successToday = winner?.estimate.status === "ok" && freshProfile &&
        data.profile!.windowEndUtc === volumeWindowEnd(this.clock()) &&
        // The day's own window (`${day.date}T00:00Z`): runs before 08:00 Taipei still see the previous day's window
        // and must not write it again as today's row (duplicates / a skipped window around 08:00).
        data.profile!.windowEndUtc === taipeiDayWindowEnd(day.date) &&
        // RHC reuses a same-UTC-day price history (its OHLCV calls are spread across runs); Raydium's is ≤30 min old.
        (isRhc || this.clock() - Date.parse(data.profile!.observedAt) <= 1_800_000) &&
        !!data.chainObservedAt && Date.parse(data.chainObservedAt) >= day.start;
      const pending = and(eq(daily.poolAddress, data.poolId), eq(daily.snapshotDate, day.date), eq(daily.status, "pending"));
      if (successToday && data.payload && winner?.estimate.status === "ok") {
        // First success of the day: the row (seeded by prepareDaily, or now for a pool that joined since) turns
        // ok exactly once; later successes find no pending row and change nothing (no duplicates, no overwrite).
        // The pool's own feed seeds it (any Solana feed): a pool that joined since today's prepareDaily.
        await this.seedDaily(tx, day, data.poolId, true, Object.keys(SOLANA_FEED_PROTOCOL));
        const metrics = (column: string) => sql`(SELECT ${sql.raw(column)} FROM ${pool} p WHERE p.pool_address=${data.poolId})`;
        await tx.update(daily).set({ status: "ok", capturedAt: data.payload.fetchedAt, finalizedAt: nowSql,
          highestRangeAprPct: winner.estimate.aprPct, highestRangeId: winner.id, tickLower: winner.tickLower,
          tickUpper: winner.tickUpper, priceLower: winner.priceLower, priceUpper: winner.priceUpper,
          presets: data.payload.presets, referenceCapitalUsd: data.payload.referenceCapitalUsd, chainObservedAt: data.chainObservedAt,
          economicsObservedAt: observed?.economics ?? data.profile!.observedAt, volumeObservedAt: observed?.hourly ?? data.profile!.observedAt,
          sample: data.payload.sample, failureReason: null,
          // Pool metrics as of the capture (the seeded row holds the day's first run's).
          tvlUsd: metrics("tvl_usd"), volume24hUsd: metrics("volume_24h_usd"), fees24hUsd: metrics("fees_24h_usd"),
          poolFeeAprPct: metrics("pool_fee_apr_pct"), poolMetricsObservedAt: metrics("metrics_observed_at"),
        }).where(pending);
      } else if (status !== "ok") {
        await tx.update(daily).set({ failureReason: `${status}:${data.issues.join("; ").slice(0, 400)}` }).where(pending);
      }
      return { poolId: data.poolId, status };
    });
  }
}
