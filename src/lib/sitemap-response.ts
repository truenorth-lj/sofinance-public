/** Plain crawler response headers: Next.js App Router otherwise appends RSC `Vary` values. */
export const SITEMAP_CONTENT_TYPE = "application/xml; charset=utf-8";
export const SITEMAP_CACHE_CONTROL = "public, max-age=300, s-maxage=900, stale-while-revalidate=3600";
export const SITEMAP_CDN_CACHE_CONTROL = "public, s-maxage=900, stale-while-revalidate=3600";
export const PLAIN_VARY = "Accept-Encoding";

/** Next.js flight / RSC request headers that must not appear on sitemap `Vary`. */
export const RSC_VARY_TOKENS = [
  "rsc",
  "next-router-state-tree",
  "next-router-prefetch",
  "next-router-segment-prefetch",
  "next-url",
] as const;

export const SITEMAP_PATHS = ["/sitemap.xml", "/sitemap-index.xml", "/sitemap-0.xml"] as const;

export const SITEMAP_RESPONSE_HEADERS = {
  "Content-Type": SITEMAP_CONTENT_TYPE,
  "Cache-Control": SITEMAP_CACHE_CONTROL,
  "CDN-Cache-Control": SITEMAP_CDN_CACHE_CONTROL,
  Vary: PLAIN_VARY,
} as const;

export function sitemapXmlResponse(xml: string): Response {
  return new Response(xml, { headers: SITEMAP_RESPONSE_HEADERS });
}

export function varyHasRscToken(vary: string | null | undefined): boolean {
  if (!vary) return false;
  const tokens = vary.split(",").map((part) => part.trim().toLowerCase()).filter(Boolean);
  return RSC_VARY_TOKENS.some((token) => tokens.includes(token));
}

/** Keep `Accept-Encoding` when the response already varies on compression; otherwise set it. */
export function plainVaryHeader(current: string | null | undefined): string {
  if (!current) return PLAIN_VARY;
  const kept = current.split(",").map((part) => part.trim()).filter((part) => {
    const lower = part.toLowerCase();
    return lower.length > 0 && !RSC_VARY_TOKENS.includes(lower as (typeof RSC_VARY_TOKENS)[number]);
  });
  if (!kept.some((part) => part.toLowerCase() === "accept-encoding")) kept.push(PLAIN_VARY);
  return kept.join(", ");
}

export function isSitemapPath(pathname: string): boolean {
  return (SITEMAP_PATHS as readonly string[]).includes(pathname);
}
