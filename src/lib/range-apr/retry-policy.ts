/**
 * How the browser treats a failed range-APR read (`/api/pool-range-apr`, `/api/protocol-pools/range-apr`).
 * Its own module so the client cache and the card hook agree on one number.
 */

/** A failed read is remembered this long by the client cache, so the same request is not repeated sooner. */
export const RANGE_APR_FAILURE_TTL_MS = 10_000;

/** One automatic retry per pool, once the remembered failure has expired (so the retry reaches the server). */
export const RANGE_APR_RETRY_DELAY_MS = RANGE_APR_FAILURE_TTL_MS + 500;
