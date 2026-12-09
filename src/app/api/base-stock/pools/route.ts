import { listBaseStockPools } from "@/lib/base-stock/load";
import { NO_STORE_HEADERS } from "@/lib/http/no-store";

export const dynamic = "force-dynamic";

const PUBLIC_ERROR = "Pool data is temporarily unavailable.";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const token = url.searchParams.get("token") ?? undefined;
  const minRaw = url.searchParams.get("minTvlUsd");
  const minTvlUsd = minRaw === null || minRaw === "" ? undefined : Number(minRaw);
  if (minTvlUsd !== undefined && (!Number.isFinite(minTvlUsd) || minTvlUsd < 0)) {
    return Response.json({ error: "minTvlUsd must be zero or greater" }, { status: 400, headers: NO_STORE_HEADERS });
  }
  try {
    const result = await listBaseStockPools({ token, minTvlUsd });
    return Response.json(result, { headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=120" } });
  } catch {
    return Response.json({ error: PUBLIC_ERROR }, { status: 503, headers: NO_STORE_HEADERS });
  }
}
