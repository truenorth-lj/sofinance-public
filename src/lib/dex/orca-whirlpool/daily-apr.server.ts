import "@/lib/engine-host";
import "server-only";

import { ORCA_ALLOWLISTED_POOLS } from "@sofinance/engine/protocols/orca/constants";
import { fetchOrcaPools, type OrcaPoolSummary } from "@sofinance/engine/protocols/orca/discovery";
import { lastCompleteUtcDayStart, SECONDS_PER_DAY, utcDate } from "@/lib/apr-series";
import { orcaDailyAprAssumptions } from "@/lib/dex/orca-whirlpool/daily-apr-assumptions";
import { geckoOhlcvUrl, geckoPoolsUrl } from "@/lib/pool-metrics/gecko";
import { geckoJson, type PoolDailyAprResult } from "@/lib/pool-daily-apr";
import { parseGeckoDailyVolumes, POOL_DAILY_APR_LABEL } from "@/lib/pool-daily-apr-math";
import { buildStoredTvlDailyAprPoints } from "@/lib/stored-tvl-daily-apr";
import { DexError } from "../errors";

const DAILY_APR_DAYS = 90;
const ORCA_READ_TIMEOUT_MS = 15_000;

type OrcaDailyAprDeps = {
  fetcher?: typeof fetch;
  nowSeconds?: number;
  /** Stored daily TVL (`date` → USD) for the pool between two UTC days; a throw means "unavailable", never a failure. */
  storedTvl?: (poolId: string, from: string, to: string) => Promise<ReadonlyMap<string, number>>;
};

/** The pool's creation time from GeckoTerminal (unix seconds), or null when it did not say. */
async function geckoCreatedAtSeconds(fetcher: typeof fetch, poolId: string): Promise<number | null> {
  const answer = await geckoJson(fetcher, `${geckoPoolsUrl("solana")}/${encodeURIComponent(poolId)}`);
  if (!answer.ok) return null;
  const created = (answer.body as { data?: { attributes?: { pool_created_at?: unknown } } } | null)?.data?.attributes?.pool_created_at;
  const millis = typeof created === "string" ? Date.parse(created) : NaN;
  return Number.isFinite(millis) && millis > 0 ? Math.floor(millis / 1000) : null;
}

/**
 * /api/pool-daily-apr for Orca Whirlpool: only the curated pools get this series (anything else is null so the registry
 * moves on). GeckoTerminal's daily volume, the pool's fee and LP share and today's TVL from Orca's API, and TVL stored per
 * day where the store has it. Nothing is invented: a source that did not answer is named in `degraded` and the series
 * keeps what the others returned; with neither volume nor the pool figures there is no series and the call fails.
 */
export async function orcaPoolDailyApr(poolId: string, deps: OrcaDailyAprDeps = {}): Promise<PoolDailyAprResult | null> {
  if (!ORCA_ALLOWLISTED_POOLS.some((pool) => pool.poolAddress === poolId)) return null;
  const fetcher = deps.fetcher ?? fetch;
  const nowSeconds = deps.nowSeconds ?? Math.floor(Date.now() / 1000);
  const lastDay = lastCompleteUtcDayStart(nowSeconds);
  const firstDay = lastDay - (DAILY_APR_DAYS - 1) * SECONDS_PER_DAY;
  const orcaPool = async (): Promise<OrcaPoolSummary> => {
    const [summary] = await fetchOrcaPools({ fetcher, poolAddresses: [poolId], strict: true, signal: AbortSignal.timeout(ORCA_READ_TIMEOUT_MS) });
    if (!summary) throw new Error("Orca did not return the pool");
    return summary;
  };
  const storedTvl = async (): Promise<{ tvl: ReadonlyMap<string, number>; problem?: string }> => {
    if (!deps.storedTvl) return { tvl: new Map() };
    try {
      return { tvl: await deps.storedTvl(poolId, utcDate(firstDay), utcDate(lastDay)) };
    } catch {
      return { tvl: new Map(), problem: "the stored daily TVL could not be read" };
    }
  };
  // One GeckoTerminal call per request while the pool is old: the creation day can only fall inside the window when
  // GeckoTerminal has fewer candles than the window holds, and only then is the pool asked when it was created.
  const volumeAndCreation = async () => {
    const volume = await geckoJson(fetcher, geckoOhlcvUrl("solana", poolId, "day", { limit: DAILY_APR_DAYS, currency: "usd" }));
    const volumes = volume.ok ? parseGeckoDailyVolumes(volume.body) : [];
    const createdAtSeconds = volumes.length > 0 && volumes.length < DAILY_APR_DAYS ? await geckoCreatedAtSeconds(fetcher, poolId) : null;
    return { volume, volumes, createdAtSeconds };
  };
  const [pool, { volume, volumes, createdAtSeconds }, stored] = await Promise.all([
    orcaPool().then((summary) => ({ ok: true as const, summary }), (error: unknown) => ({ ok: false as const, reason: error instanceof Error ? error.message : "pool read failed" })),
    volumeAndCreation(),
    storedTvl(),
  ]);
  const summary = pool.ok ? pool.summary : null;
  if (!summary && volumes.length === 0) {
    throw new DexError("UPSTREAM", `Orca pool data did not answer (pool: ${pool.ok ? "no fee or TVL" : pool.reason}; volume: ${volume.ok ? "no daily volume" : volume.reason})`);
  }
  const points = buildStoredTvlDailyAprPoints({
    volumes, feeRate: summary?.feeRate ?? null, lpFeeFraction: summary ? 1 - summary.protocolFeeShare : null, tvlUsd: summary?.tvlUsd ?? null,
    createdAtSeconds, nowSeconds, storedTvl: stored.tvl,
  });
  const storedDays = points.filter((point) => stored.tvl.has(point.date)).length;
  const sources = [
    ...(summary ? ["Orca API v2 /pools/{address} (feeRate, protocolFeeRate, TVL)"] : []),
    ...(volumes.length ? [`${geckoPoolsUrl("solana")}/{pool}/ohlcv/day (USD volume)`] : []),
    ...(storedDays ? [`SoFinance store: the Orca pool TVL saved once per UTC day (${storedDays} ${storedDays === 1 ? "day" : "days"})`] : []),
  ];
  const degraded = [
    !summary && `the Orca pool fee and TVL could not be read (${pool.ok ? "no TVL" : pool.reason})`,
    !volumes.length && `GeckoTerminal daily volume did not answer (${volume.ok ? "no days" : volume.reason})`,
    stored.problem,
  ].filter((reason): reason is string => Boolean(reason));
  return {
    poolId, label: POOL_DAILY_APR_LABEL,
    assumptions: orcaDailyAprAssumptions({ storedDays, days: points.length, ...(summary?.adaptiveFeeEnabled ? { adaptiveFee: true } : {}), ...(stored.problem ? { storeProblem: stored.problem } : {}) }),
    feeRate: summary?.feeRate ?? null,
    // Orca's own published APR is not used.
    published: { dayFeeApr: null, weekFeeApr: null, monthFeeApr: null },
    points, sources, fetchedAt: new Date(nowSeconds * 1000).toISOString(),
    ...(degraded.length ? { degraded: degraded.join("; ") } : {}),
  };
}
