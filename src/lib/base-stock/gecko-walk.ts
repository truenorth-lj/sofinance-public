import { geckoDexPoolsUrl, geckoGate, geckoSearchPoolsUrl } from "@/lib/pool-metrics/gecko";
import { geckoGatedJson, isGeckoRateLimited } from "@/lib/pool-metrics/gecko-fetch";
import type { ThrottleGate } from "@/lib/range-apr/throttle-gate";
import { isRetryableFailure } from "@/lib/range-apr/upstream-retry";
import { DEX_SCAN } from "./venues";

/**
 * GeckoTerminal's keyless API caps dex pool lists at this page. Page 11 is not a real page:
 * requesting it only burns the shared IP quota.
 */
export const FREE_TIER_PAGE_CAP = 10;
/** Dex pool lists return this many rows until the last page. */
export const GECKO_DEX_PAGE_SIZE = 20;
/**
 * The shared GeckoTerminal gate serialises calls, so the walk never has more than one in flight.
 * Kept as a named constant for tests that assert the cap.
 */
export const WALK_CONCURRENCY = 1;
/**
 * The whole list read gives up after this and returns whatever verified pages it already has.
 * Serialised through the shared gate (250 ms spacing), a cold walk of both dexes plus ticker
 * searches needs more than the old 8 s burst budget.
 */
export const WALK_DEADLINE_MS = 30_000;
const WALK_FETCH_TIMEOUT_MS = 4_000;
const WALK_ATTEMPTS = 3;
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
  /** Shared GeckoTerminal gate. Tests pass their own so cooldowns do not leak. */
  gate?: ThrottleGate;
};

type GeckoPage = { body: unknown; fallbackDexId?: string };

type CollectedBodies = {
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

function pageEntryCount(body: unknown): number {
  if (!body || typeof body !== "object" || !("data" in body)) return 0;
  const data = (body as { data?: unknown }).data;
  return Array.isArray(data) ? data.length : 0;
}

async function fetchWithRetry(
  url: string,
  deps: WalkDeps,
  deadlineAt: number,
): Promise<FetchHit> {
  const fetcher = deps.fetcher ?? fetch;
  const gate = deps.gate ?? geckoGate;
  for (let attempt = 0; attempt < WALK_ATTEMPTS; attempt += 1) {
    const remaining = remainingMs(deps, deadlineAt);
    if (remaining <= 0) return { ok: false, stop: false };
    const timeoutMs = Math.max(1, Math.min(deps.fetchTimeoutMs ?? WALK_FETCH_TIMEOUT_MS, remaining));
    const result = await geckoGatedJson(fetcher, url, {
      gate,
      timeoutMs,
      init: { next: { revalidate: 3600 } } as RequestInit,
      retry: { attempts: 1 },
      priority: "background",
    });
    if (result.ok) return { ok: true, body: result.body };
    // 429: the shared gate is cooling down. Do not retry; Retry-After is already on the gate.
    if (isGeckoRateLimited(result)) return { ok: false, stop: false };
    // 404 / other 4xx means this page does not exist. Later pages will not either.
    const stop = result.status === 404 || result.status === 400 || !isRetryableFailure(result.reason);
    if (stop || attempt + 1 >= WALK_ATTEMPTS) return { ok: false, stop };
    const hinted = result.retryAfterMs;
    const backoff = Math.min(
      GECKO_FAILURE_BACKOFF_CAP_MS,
      hinted && hinted > 0 ? hinted : GECKO_FAILURE_BACKOFF_BASE_MS * 2 ** attempt,
      remainingMs(deps, deadlineAt),
    );
    if (backoff <= 0) return { ok: false, stop: false };
    await (deps.sleep ?? wait)(backoff);
  }
  return { ok: false, stop: false };
}

async function walkDex(
  dexId: string,
  maxPage: number,
  deps: WalkDeps,
  deadlineAt: number,
  pages: GeckoPage[],
  state: { failed: boolean; capped: Set<string> },
): Promise<void> {
  const first = await fetchWithRetry(geckoDexPoolsUrl("base", dexId, 1), deps, deadlineAt);
  if (!first.ok) {
    if (!first.stop) state.failed = true;
    return;
  }
  pages.push({ body: first.body, fallbackDexId: dexId });
  const firstCount = pageEntryCount(first.body);
  // A short or empty page is the end of the dex. Do not walk the rest of the free-tier cap.
  if (firstCount < GECKO_DEX_PAGE_SIZE) return;

  for (let page = 2; page <= maxPage; page += 1) {
    if (remainingMs(deps, deadlineAt) <= 0) {
      state.failed = true;
      return;
    }
    const hit = await fetchWithRetry(geckoDexPoolsUrl("base", dexId, page), deps, deadlineAt);
    if (!hit.ok) {
      if (!hit.stop) state.failed = true;
      if (hit.stop) return;
      continue;
    }
    pages.push({ body: hit.body, fallbackDexId: dexId });
    const count = pageEntryCount(hit.body);
    if (page === FREE_TIER_PAGE_CAP && count > 0) state.capped.add(dexId);
    if (count < GECKO_DEX_PAGE_SIZE) return;
  }
}

/**
 * One shared read of the Base stock universe: dex pages (never past the free-tier cap, and not past
 * the first short page), then ticker searches, through the shared GeckoTerminal gate and one deadline.
 * The caller filters that snapshot in memory, so a `token` filter does not start its own walk.
 */
export async function collectBaseStockBodies(deps: WalkDeps, searchQueries: readonly string[]): Promise<CollectedBodies> {
  const deadlineAt = deadlineOf(deps);
  const pages: GeckoPage[] = [];
  const state = { failed: false, capped: new Set<string>() };
  const queries = [...new Set(searchQueries.map((query) => query.trim().toLowerCase()).filter((query) => query.length > 0))];

  // Pages first. A ticker search shares the same free-tier budget; running it beside page 1 can 429 the
  // page and drop the rest of that dex.
  for (const scan of DEX_SCAN) {
    await walkDex(scan.dexId, Math.min(scan.pages, FREE_TIER_PAGE_CAP), deps, deadlineAt, pages, state);
  }
  for (const query of queries) {
    const hit = await fetchWithRetry(geckoSearchPoolsUrl("base", query), deps, deadlineAt);
    if (!hit.ok) {
      if (!hit.stop) state.failed = true;
      continue;
    }
    pages.push({ body: hit.body });
  }

  return { pages, failed: state.failed, cappedDexIds: [...state.capped] };
}

/** Follow-up searches for tickers the page walk discovered that were not in the first query set. */
export async function fetchSearchBodies(queries: readonly string[], deps: WalkDeps): Promise<{ bodies: unknown[]; failed: boolean }> {
  const deadlineAt = deadlineOf(deps);
  const unique = [...new Set(queries.map((query) => query.trim().toLowerCase()).filter((query) => query.length > 0))];
  let failed = false;
  const bodies: unknown[] = [];
  for (const query of unique) {
    const hit = await fetchWithRetry(geckoSearchPoolsUrl("base", query), deps, deadlineAt);
    if (!hit.ok) {
      if (!hit.stop) failed = true;
      continue;
    }
    bodies.push(hit.body);
  }
  return { bodies, failed };
}
