import { loadPublicSitemapEntries } from "@/lib/load-public-sitemap";
import { renderSitemapXml } from "@/lib/public-sitemap";
import { sitemapXmlResponse } from "@/lib/sitemap-response";

/**
 * Child urlset for `/sitemap-index.xml`. Same URLs and lastmod values as `/sitemap.xml`.
 * Next only treats `export const revalidate = <number>` as the route segment config.
 */
export const revalidate = 900;

export async function GET() {
  const xml = renderSitemapXml(await loadPublicSitemapEntries());
  return sitemapXmlResponse(xml);
}
