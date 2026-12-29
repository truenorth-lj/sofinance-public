import { findPublicPoolRecord } from "@/lib/public-pools";
import { loadPublicPoolsFeed } from "@/lib/public-pools-snapshot";
import { renderPublicPoolOgImage } from "./og-card";

export const alt = "SoFinance pool 7d APR";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const revalidate = 900;

const CACHE_HEADERS = {
  "Cache-Control": "public, max-age=60, s-maxage=900, stale-while-revalidate=3600",
  "CDN-Cache-Control": "public, s-maxage=900, stale-while-revalidate=3600",
} as const;

export default async function Image({ params }: { params: Promise<{ slug: string; locale?: string }> }) {
  const { slug } = await params;
  const feed = await loadPublicPoolsFeed();
  const record = feed ? findPublicPoolRecord(feed, slug) : null;
  if (!record) return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  const image = await renderPublicPoolOgImage(record);
  for (const [key, value] of Object.entries(CACHE_HEADERS)) image.headers.set(key, value);
  return image;
}
