import { ThrottleGate } from "../range-apr/throttle-gate";
import { chainAddressKey } from "@/lib/dex/address-key";

/**
 * The one GeckoTerminal client config shared by every pool-metrics path (range APR, daily APR history,
 * Robinhood Chain market-data fallback): base URL per network and ONE per-instance rate limit.
 *
 * GeckoTerminal is rate limited per egress IP (~30/min) and serverless IPs are shared with other tenants: one
 * call at a time per instance, spaced apart, and a cooldown after a 429 (see `throttle-gate.ts`). A 429 on this
 * shared gate cools every path that uses it. The Base stock list does not use this gate and does not call
 * `geckoGate.block()`: its pool snapshot is a short parallel burst (a 6s-per-page walk timed out MCP clients).
 * Base stock candle and pool-detail reads keep a separate gate.
 */
export type GeckoNetwork = "solana" | "robinhood" | "base";

const GECKO_TERMINAL_API = "https://api.geckoterminal.com/api/v2";

/** `https://api.geckoterminal.com/api/v2/networks/{network}/pools` */
export const geckoPoolsUrl = (network: GeckoNetwork) => `${GECKO_TERMINAL_API}/networks/${network}/pools`;

/** OHLCV candles for one pool. Pool ids are case-sensitive on Solana and lowercase hex on EVM networks. */
export function geckoOhlcvUrl(network: GeckoNetwork, poolId: string, timeframe: "day" | "hour", query: { limit: number; currency: "usd" | "token" }): string {
  const id = chainAddressKey(network, poolId);
  return `${geckoPoolsUrl(network)}/${encodeURIComponent(id)}/ohlcv/${timeframe}?aggregate=1&limit=${query.limit}&currency=${query.currency}`;
}

/** One page of pools on a GeckoTerminal DEX, with token records included. */
export function geckoDexPoolsUrl(network: GeckoNetwork, dexId: string, page: number): string {
  return `${GECKO_TERMINAL_API}/networks/${network}/dexes/${encodeURIComponent(dexId)}/pools?include=base_token%2Cquote_token&page=${page}`;
}

/** Pool search on one network, with token records included. */
export function geckoSearchPoolsUrl(network: GeckoNetwork, query: string): string {
  return `${GECKO_TERMINAL_API}/search/pools?query=${encodeURIComponent(query)}&network=${network}&include=base_token%2Cquote_token`;
}

/** One pool, with its tokens and DEX included. Pool ids are lowercased on EVM networks. */
export function geckoPoolUrl(network: GeckoNetwork, poolId: string): string {
  const id = chainAddressKey(network, poolId);
  return `${geckoPoolsUrl(network)}/${encodeURIComponent(id)}?include=base_token%2Cquote_token%2Cdex`;
}

/** Page / API requests (one call at a time, refused during a cooldown so a page never waits on a 429). */
export const geckoGate = new ThrottleGate({ minSpacingMs: 250, defaultCooldownMs: 20_000 });

/**
 * Cron (`rwa-apr-refresh`): GeckoTerminal calls start at least this far apart for the whole run (Solana and RHC
 * pools share one sequential queue), i.e. at most 5 calls/min.
 * Why 12 s: the keyless API we call has one rate pool per source IP, documented at "~5 calls/min, dynamic, varies by
 * server load" (docs.coingecko.com/docs/keyless-public-api, read 11/1; the older ~10/min and ~30/min pages are out of
 * date). Vercel functions leave from shared egress IPs, so other tenants draw on the same pool. Measured 11/1 00:15
 * Taipei run: 8 calls at 2.5 s spacing (1 icon tokens/multi, 1 pools/multi, 3 pools × 2 candle calls) went through
 * in ~25 s, the 9th got a 429 with no other request of ours in flight. That is a burst allowance (~8) used up at
 * ~24/min, not a long-run per-minute count, so the fix is to stay at the documented refill rate, not to retry.
 */
export const CRON_GECKO_SPACING_MS = 12_000;

/**
 * One GeckoTerminal gate per cron run, used by every pool in the queue. A 429 sets its sticky `hit429` flag and
 * blocks it for the rest of the run (`stickyBlock`: it never reopens after the cooldown), which ends the run:
 * nothing waits out a cooldown, the remaining pools go first next run. One attempt per call (`maxAttempts: 1`), so
 * no retry ever starts inside a slot without the 12 s spacing.
 */
export function createCronGeckoGate(options: { now?: () => number; sleep?: (ms: number) => Promise<void> } = {}): ThrottleGate {
  return new ThrottleGate({
    minSpacingMs: CRON_GECKO_SPACING_MS, defaultCooldownMs: 20_000, minCooldownMs: 5_000, maxCooldownMs: 60_000,
    stickyBlock: true, maxAttempts: 1, ...options,
  });
}
