import { loadPublicSitemapEntries } from "@/lib/load-public-sitemap";
import { renderSitemapXml } from "@/lib/public-sitemap";
import { sitemapXmlResponse } from "@/lib/sitemap-response";

/**
 * `/sitemap.xml`. Hand-rendered so `<lastmod>` precedes `xhtml:link` (see `renderSitemapXml`).
 *
 * Same ISR window as /pools/[slug], the homepage, and HOMEPAGE_POOLS_REVALIDATE_SECONDS
 * (`SITEMAP_REVALIDATE_SECONDS`). Without this, Next prerenders /sitemap.xml once per deploy and new pool slugs
 * stay missing until the next build. This is ISR (at most one regeneration per window, and only if the sitemap is
 * requested after it goes stale) — not per-request dynamic rendering.
 * Next only treats `export const revalidate = <number>` as the route segment config.
 *
 * Response headers omit Next.js RSC `Vary` values so Googlebot and Cloudflare see a plain XML document.
 */
export const revalidate = 900;

export async function GET() {
  const xml = renderSitemapXml(await loadPublicSitemapEntries());
  return sitemapXmlResponse(xml);
}
