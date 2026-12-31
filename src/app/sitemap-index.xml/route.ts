import { loadPublicSitemapEntries } from "@/lib/load-public-sitemap";
import { renderSitemapIndexXml, SITEMAP_CHILD_PATH, sitemapIndexLastmod } from "@/lib/public-sitemap";
import { sitemapXmlResponse } from "@/lib/sitemap-response";
import { getCanonicalSiteUrl } from "@/lib/public-urls";

/**
 * Alternate sitemap index for Search Console. Points at `/sitemap-0.xml`, which lists the same URLs as `/sitemap.xml`.
 * Next only treats `export const revalidate = <number>` as the route segment config.
 */
export const revalidate = 900;

export async function GET() {
  const entries = await loadPublicSitemapEntries();
  const xml = renderSitemapIndexXml([
    { loc: `${getCanonicalSiteUrl()}${SITEMAP_CHILD_PATH}`, lastmod: sitemapIndexLastmod(entries) },
  ]);
  return sitemapXmlResponse(xml);
}
