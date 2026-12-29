import { loadPublicPoolsFeed } from "@/lib/public-pools-snapshot";

export const revalidate = 900;

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
} as const;

const CACHE_HEADERS = {
  "Cache-Control": "public, max-age=60, s-maxage=900, stale-while-revalidate=3600",
  "CDN-Cache-Control": "public, s-maxage=900, stale-while-revalidate=3600",
  "Vercel-CDN-Cache-Control": "public, s-maxage=900, stale-while-revalidate=3600",
} as const;

/** Read-only listed pools for partners and agents. Cached snapshot; no per-request RPC. */
export async function GET() {
  try {
    const feed = await loadPublicPoolsFeed();
    if (!feed) {
      return Response.json({ error: "Pool snapshot unavailable" }, {
        status: 503,
        headers: { ...CORS_HEADERS, "Cache-Control": "no-store" },
      });
    }
    return Response.json(feed, { headers: { ...CORS_HEADERS, ...CACHE_HEADERS } });
  } catch {
    return Response.json({ error: "Pool snapshot unavailable" }, {
      status: 503,
      headers: { ...CORS_HEADERS, "Cache-Control": "no-store" },
    });
  }
}

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}
