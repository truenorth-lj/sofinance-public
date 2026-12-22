import { apiError } from "@/lib/api-response";
import { isKnownPool } from "@/lib/dex";
import { NO_STORE_HEADERS } from "@/lib/http/no-store";
import { HourlyClosesUnavailableError, loadHourlyCloses } from "@/lib/pool-metrics/hourly-closes.server";
import { logSafeWarn } from "@/lib/safe-error-log";

/**
 * Cached hourly closes (GeckoTerminal, token currency) for the historical-average range.
 * The browser calls this route; the route is the only caller of the upstream, and the response is
 * shared (Data Cache inside the loader, CDN cache here).
 */
const ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const CACHE_HEADERS = {
  "Cache-Control": "public, max-age=300",
  "CDN-Cache-Control": "public, s-maxage=1800, stale-while-revalidate=3600",
};
const STALE_CACHE_HEADERS = {
  "Cache-Control": "public, max-age=15",
  "CDN-Cache-Control": "public, s-maxage=15",
};

export async function GET(request: Request) {
  const url = new URL(request.url);
  const poolId = url.searchParams.get("poolId");
  const mintA = url.searchParams.get("mintA");
  const mintB = url.searchParams.get("mintB");
  if (!poolId || !mintA || !mintB || !ADDRESS.test(poolId) || !ADDRESS.test(mintA) || !ADDRESS.test(mintB)) {
    return apiError(new Error("poolId, mintA and mintB are required"), "A valid pool and its two tokens are required", 400);
  }
  let known = false;
  try {
    known = await isKnownPool(poolId);
  } catch (error) {
    return apiError(error, "Hourly prices are not available right now", 503);
  }
  if (!known) {
    return apiError(new Error("Unknown pool"), "Unknown pool", 404);
  }
  try {
    const body = await loadHourlyCloses({ poolId, mintA, mintB });
    return Response.json(body, { headers: body.stale ? STALE_CACHE_HEADERS : CACHE_HEADERS });
  } catch (error) {
    if (error instanceof HourlyClosesUnavailableError) {
      logSafeWarn("Hourly prices are not available right now", { poolId, retryAfterSeconds: error.retryAfterSeconds });
      return Response.json(
        { error: "Hourly prices are not available right now" },
        { status: 503, headers: { ...NO_STORE_HEADERS, "Retry-After": String(error.retryAfterSeconds) } },
      );
    }
    return apiError(error, "Hourly prices are not available right now", 503);
  }
}
