import { buildPublicSitemap, renderSitemapXml } from "@/lib/public-sitemap";

/**
 * `/sitemap.xml`. Hand-rendered so `<lastmod>` precedes `xhtml:link` (see `renderSitemapXml`).
 *
 * Same ISR window as /pools/[slug], the homepage, and HOMEPAGE_POOLS_REVALIDATE_SECONDS
 * (`SITEMAP_REVALIDATE_SECONDS`). Without this, Next prerenders /sitemap.xml once per deploy and new pool slugs
 * stay missing until the next build. This is ISR (at most one regeneration per window, and only if the sitemap is
 * requested after it goes stale) — not per-request dynamic rendering.
 * Next only treats `export const revalidate = <number>` as the route segment config.
 */
export const revalidate = 900;

export async function GET() {
  const buildTime = new Date().toISOString();
  // Dynamic import: the server-only snapshot loader is not pulled in until this handler runs.
  const { loadHomepagePoolsSnapshot } = await import("@/lib/homepage-pools-snapshot");
  const xml = renderSitemapXml(buildPublicSitemap(buildTime, await loadHomepagePoolsSnapshot()));
  return new Response(xml, { headers: { "Content-Type": "application/xml; charset=utf-8" } });
}
