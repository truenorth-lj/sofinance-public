import { suggestRangeForPool } from "@/lib/base-stock/load";
import { NO_STORE_HEADERS } from "@/lib/http/no-store";
import type { HistoryWindow } from "@/lib/base-stock/historical-coverage";

export const dynamic = "force-dynamic";

const PUBLIC_ERROR = "Pool data is temporarily unavailable.";
const POOL_OR_TICKER = /^(?:0x(?:[0-9a-fA-F]{40}|[0-9a-fA-F]{64})|[A-Za-z][A-Za-z0-9]{0,6}(?:\.[A-Za-z])?c)$/;

function publicMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : "";
  if (message && message.length < 180 && !/https?:|gecko|rpc/i.test(message)) return message;
  return PUBLIC_ERROR;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const poolId = url.searchParams.get("poolId") ?? "";
  if (!POOL_OR_TICKER.test(poolId)) {
    return Response.json({ error: "Enter a pool id or a stock ticker such as NVDAc." }, { status: 400, headers: NO_STORE_HEADERS });
  }
  const windowRaw = url.searchParams.get("window") ?? "7d";
  if (windowRaw !== "7d" && windowRaw !== "30d") {
    return Response.json({ error: "window must be 7d or 30d" }, { status: 400, headers: NO_STORE_HEADERS });
  }
  const window: HistoryWindow = windowRaw;
  const minRaw = url.searchParams.get("priceMin");
  const maxRaw = url.searchParams.get("priceMax");
  const priceMin = minRaw === null || minRaw === "" ? undefined : Number(minRaw);
  const priceMax = maxRaw === null || maxRaw === "" ? undefined : Number(maxRaw);
  if ((priceMin === undefined) !== (priceMax === undefined) ||
    (priceMin !== undefined && priceMax !== undefined && !(priceMax > priceMin && priceMin > 0))) {
    return Response.json({ error: "priceMin and priceMax must both be set, and priceMax must be above priceMin" }, { status: 400, headers: NO_STORE_HEADERS });
  }
  try {
    const result = await suggestRangeForPool({ poolId, window, priceMin, priceMax });
    const headers = result.status === "unavailable" || result.stale
      ? { "Cache-Control": "public, s-maxage=15, stale-while-revalidate=30" }
      : { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=120" };
    return Response.json(result, { headers });
  } catch (error) {
    const message = publicMessage(error);
    const status = message.startsWith("That pool") || message.startsWith("The on-chain") ? 404 : 503;
    return Response.json({ error: message }, { status, headers: NO_STORE_HEADERS });
  }
}
