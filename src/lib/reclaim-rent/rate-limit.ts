import { clientIp } from "@/lib/request-origin/client-ip";
import { slidingWindowLimiter } from "@/lib/tx-send/rate-limit";

/**
 * Per-IP limits for the Reclaim rent routes (in-memory per instance, like `/api/tx-send`). A scan reads the wallet's
 * token accounts and a little history, so it gets the tighter budget; prepare re-scans and simulates.
 */
const RECLAIM_SCANS_PER_IP_PER_MINUTE = 6;
const RECLAIM_ROUTES_PER_IP_PER_MINUTE = 30;

const scans = slidingWindowLimiter(RECLAIM_SCANS_PER_IP_PER_MINUTE);
const routes = slidingWindowLimiter(RECLAIM_ROUTES_PER_IP_PER_MINUTE);

/** True when this request is over its limit. `heavy` is a scan or prepare (both read the whole wallet). */
export function reclaimRateLimited(request: Request, heavy: boolean, now = Date.now()): boolean {
  const ip = clientIp(request);
  return (heavy ? scans : routes).limited(ip, now);
}
