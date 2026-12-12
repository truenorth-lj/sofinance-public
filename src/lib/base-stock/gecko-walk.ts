import { geckoDexPoolsUrl, geckoGate, geckoSearchPoolsUrl } from "@/lib/pool-metrics/gecko";
import { isRetryableFailure } from "@/lib/range-apr/upstream-retry";
import { fetchJsonOnce } from "@/lib/range-apr/upstream-http";
import { DEX_SCAN } from "./venues";

/**
 * GeckoTerminal's keyless API caps dex pool lists at this page. Page 11 is not a real page:
 * requesting it only burns the shared IP quota.
 */
export const FREE_TIER_PAGE_CAP = 10;
/** Dex pool lists return this many rows until the last page. */
export const GECKO_DEX_PAGE_SIZE = 20;
/**
 * How many list calls may be in flight together. A cold `list_base_stock_pools` used to space
 * every page 6s apart (10 pages ≈ 54s, then a search per ticker), which timed out MCP clients
 * at 60s. A short burst of the same calls finishes in a few seconds; 429s back off inside the deadline.
 */
export const WALK_CONCURRENCY = 4;
/** The whole list read gives up after this and returns whatever verified pages it already has. */
export const WALK_DEADLINE_MS = 8_000;
export const WALK_FETCH_TIMEOUT_MS = 4_000;
export const WALK_ATTEMPTS = 3;
export const GECKO_FAILURE_BACKOFF_BASE_MS = 1_000;
export const GECKO_FAILURE_BACKOFF_CAP_MS = 20_000;

export type WalkDeps = {
  fetcher?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  /** Test clock. Production uses `Date.now`. A frozen clock never trips the deadline. */
  nowMs?: number;
  fetchTimeoutMs?: number;
  walkDeadlineMs?: number;
  /** Absolute deadline. The list loader sets this once so page reads and searches share it. */
  deadlineAt?: number;
};

export type GeckoPage = { body: unknown; fallbackDexId?: string };

export type CollectedBodies = {
  pages: GeckoPage[];
  /** True when a retryable call failed or the deadline cut the walk short. */
  failed: boolean;
  /** Dex ids whose free-tier cap page still returned pools, so a later page was not read. */
  cappedDexIds: string[];
};

type FetchHit = { ok: true; body: unknown } | { ok: false; stop: boolean };

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function nowOf(deps: WalkDeps): number {
  return deps.nowMs ?? Date.now();
}

function deadlineOf(deps: WalkDeps): number {
  return deps.deadlineAt ?? nowOf(deps) + (deps.walkDeadlineMs ?? WALK_DEADLINE_MS);
}

function remainingMs(deps: WalkDeps, deadlineAt: number): number {
  return deadlineAt - nowOf(deps);
}

/**
 * One pause for the whole walk. A free-tier 429 often sends `Retry-After: 0`; retrying at once
 * makes every queued call fail the same way. Later calls wait out the pause that is already running.
 */
function createPacer(sleep: (ms: number) => Promise<void>, now: () => number) {
  let until = 0;
  let sleeping: Promise<void> | null = null;
  return {
    async wait(deadlineAt: number): Promise<boolean> {
      if (sleeping) await sleeping;
      return deadlineAt - now() > 0;
    },
    pause(ms: number, deadlineAt: number): Promise<void> {
      const bounded = Math.min(ms, Math.max(0, deadlineAt - now()));
      if (bounded <= 0) return Promise.resolve();
      const target = now() + bounded;
      if (sleeping && target <= until) return sleeping;
      if (target <= until) return Promise.resolve();
      until = target;
      if (sleeping) return sleeping;
      const pending = sleep(bounded).finally(() => {
        if (sleeping === pending) sleeping = null;
      });
      sleeping = pending;
      return pending;
    },
  };
}

type Pacer = ReturnType<typeof createPacer>;

/** At most `limit` tasks run at once. Backoff sleeps stay outside the slot so a retry does not stall the others. */
export function createLimiter(limit: number): <T>(task: () => Promise<T>) => Promise<T> {
  let active = 0;
  const waiting: Array<() => void> = [];
  const pump = () => {
    while (active < limit && waiting.length > 0) {
      const start = waiting.shift();
      if (!start) break;
      active += 1;
      start();
    }
  };
  return function run<T>(task: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      waiting.push(() => {
        task().then(resolve, reject).finally(() => {
          active -= 1;
          pump();
        });
      });
      pump();
    });
  };
}

function pageEntryCount(body: unknown): number {
  if (!body || typeof body !== "object" || !("data" in body)) return 0;
  const data = (body as { data?: unknown }).data;
  return Array.isArray(data) ? data.length : 0;
}

async function fetchWithRetry(
  url: string,
  limit: <T>(task: () => Promise<T>) => Promise<T>,
  deps: WalkDeps,
  deadlineAt: number,
  pacer: Pacer,
): Promise<FetchHit> {
  const fetcher = deps.fetcher ?? fetch;
  for (let attempt = 0; attempt < WALK_ATTEMPTS; attempt += 1) {
    if (!await pacer.wait(deadlineAt)) return { ok: false, stop: false };
    const remaining = remainingMs(deps, deadlineAt);
    if (remaining <= 0) return { ok: false, stop: false };
    const timeoutMs = Math.max(1, Math.min(deps.fetchTimeoutMs ?? WALK_FETCH_TIMEOUT_MS, remaining));
    const result = await limit(() => fetchJsonOnce(fetcher, url, timeoutMs, { next: { revalidate: 3600 } } as RequestInit));
    if (result.ok) return { ok: true, body: result.body };
    // 404 / other 4xx means this page does not exist. Later pages will not either.
    const stop = result.status === 404 || result.status === 400 || !isRetryableFailure(result.reason);
    if (stop || attempt + 1 >= WALK_ATTEMPTS) return { ok: false, stop };
    // `Retry-After: 0` is not a reason to retry immediately. The free tier sends that while it is still limiting.
    const hinted = result.retryAfterMs;
    const backoff = Math.min(
      GECKO_FAILURE_BACKOFF_CAP_MS,
      hinted && hinted > 0 ? hinted : GECKO_FAILURE_BACKOFF_BASE_MS * 2 ** attempt,
      remainingMs(deps, deadlineAt),
    );
    if (backoff <= 0) return { ok: false, stop: false };
    await pacer.pause(backoff, deadlineAt);
  }
  return { ok: false, stop: false };
}

async function walkDex(
  dexId: string,
  maxPage: number,
  limit: <T>(task: () => Promise<T>) => Promise<T>,
  deps: WalkDeps,
  deadlineAt: number,
  pacer: Pacer,
  pages: GeckoPage[],
  state: { failed: boolean; capped: Set<string> },
): Promise<void> {
  const first = await fetchWithRetry(geckoDexPoolsUrl("base", dexId, 1), limit, deps, deadlineAt, pacer);
  if (!first.ok) {
    if (!first.stop) state.failed = true;
    return;
  }
  pages.push({ body: first.body, fallbackDexId: dexId });
  const firstCount = pageEntryCount(first.body);
  // A short or empty page is the end of the dex. Do not walk the rest of the free-tier cap.
  if (firstCount < GECKO_DEX_PAGE_SIZE) return;

  let next = 2;
  while (next <= maxPage) {
    if (remainingMs(deps, deadlineAt) <= 0) {
      state.failed = true;
      return;
    }
    const end = Math.min(maxPage, next + WALK_CONCURRENCY - 1);
    const wave: number[] = [];
    for (let page = next; page <= end; page += 1) wave.push(page);
    const hits = await Promise.all(wave.map((page) => fetchWithRetry(geckoDexPoolsUrl("base", dexId, page), limit, deps, deadlineAt, pacer)));
    let short = false;
    for (let index = 0; index < wave.length; index += 1) {
      const page = wave[index];
      const hit = hits[index];
      if (page === undefined || hit === undefined) continue;
      if (!hit.ok) {
        if (hit.stop) short = true;
        else state.failed = true;
        continue;
      }
      pages.push({ body: hit.body, fallbackDexId: dexId });
      const count = pageEntryCount(hit.body);
      if (count < GECKO_DEX_PAGE_SIZE) short = true;
      if (page === FREE_TIER_PAGE_CAP && count > 0) state.capped.add(dexId);
    }
    if (short) return;
    next = end + 1;
  }
}

/**
 * One shared read of the Base stock universe: dex pages (never past the free-tier cap, and not past
 * the first short page), then ticker searches, under one concurrency limit and one deadline.
 * The caller filters that snapshot in memory, so a `token` filter does not start its own walk.
 */
export async function collectBaseStockBodies(deps: WalkDeps, searchQueries: readonly string[]): Promise<CollectedBodies> {
  const sleep = deps.sleep ?? wait;
  const busy = geckoGate.blockedForMs();
  // The shared Solana gate is cooling down. Wait at most a second, then try; do not serialize the list behind it.
  if (busy > 0) await sleep(Math.min(busy, 1_000));

  const deadlineAt = deadlineOf(deps);
  const limit = createLimiter(WALK_CONCURRENCY);
  const pacer = createPacer(sleep, () => nowOf(deps));
  const pages: GeckoPage[] = [];
  const state = { failed: false, capped: new Set<string>() };
  const queries = [...new Set(searchQueries.map((query) => query.trim().toLowerCase()).filter((query) => query.length > 0))];

  // Pages first. A ticker search shares the same free-tier budget; running it beside page 1 can 429 the
  // page and drop the rest of that dex.
  await Promise.all(DEX_SCAN.map((scan) => (
    walkDex(scan.dexId, Math.min(scan.pages, FREE_TIER_PAGE_CAP), limit, deps, deadlineAt, pacer, pages, state)
  )));
  await Promise.all(queries.map(async (query) => {
    const hit = await fetchWithRetry(geckoSearchPoolsUrl("base", query), limit, deps, deadlineAt, pacer);
    if (!hit.ok) {
      if (!hit.stop) state.failed = true;
      return;
    }
    pages.push({ body: hit.body });
  }));

  return { pages, failed: state.failed, cappedDexIds: [...state.capped] };
}

/** Follow-up searches for tickers the page walk discovered that were not in the first query set. */
export async function fetchSearchBodies(queries: readonly string[], deps: WalkDeps): Promise<{ bodies: unknown[]; failed: boolean }> {
  const deadlineAt = deadlineOf(deps);
  const limit = createLimiter(WALK_CONCURRENCY);
  const pacer = createPacer(deps.sleep ?? wait, () => nowOf(deps));
  const unique = [...new Set(queries.map((query) => query.trim().toLowerCase()).filter((query) => query.length > 0))];
  let failed = false;
  const bodies: unknown[] = [];
  await Promise.all(unique.map(async (query) => {
    const hit = await fetchWithRetry(geckoSearchPoolsUrl("base", query), limit, deps, deadlineAt, pacer);
    if (!hit.ok) {
      if (!hit.stop) failed = true;
      return;
    }
    bodies.push(hit.body);
  }));
  return { bodies, failed };
}
