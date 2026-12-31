import type { MetadataRoute } from "next";
import { articleCanonicalPath, listBlogArticles } from "@/lib/blog";
import { DOCS_PAGES } from "@/lib/docs-nav";
import { GUIDE_PAGES, GUIDES_UPDATED } from "@/lib/guides";
import type { HomepagePoolsSnapshot } from "@/lib/homepage-pools";
import { poolSitemapEntries } from "@/lib/public-pool-pages";
import { LOCALE_HTML_LANG } from "@/i18n/config";
import { COVERAGE, indexedLocalesFor, type Coverage } from "@/i18n/coverage";
import { localizedPath } from "@/i18n/routing";
import { AGENT_ROUTE, APP_ROUTES, BLOG_ROUTES, FAQ_ROUTE, GUIDE_ROUTES, LEGAL_ROUTES, MCP_ROUTE, getCanonicalSiteUrl } from "@/lib/public-urls";

/**
 * Last real edit of the hand-written public copy (docs and FAQ). Bump when that copy changes; a build date would
 * claim changes that did not happen.
 */
export const PUBLIC_COPY_UPDATED = "2026-10-30";
/** Last visible edit of /mcp (#625 added the code links section, 2026-12-09; later commits only refactored). */
export const MCP_PAGE_UPDATED = "2026-12-09";
/** First publish of the English agentic desk. */
export const AGENT_PAGE_UPDATED = "2026-12-31";
/** Last visible edit of /faq (#625 added the compound Q&A, 2026-12-09). */
export const FAQ_PAGE_UPDATED = "2026-12-09";
/** Last legal-copy edit of /terms (#139). Later commits only swapped the marketing header. */
export const TERMS_UPDATED = "2026-10-24";

/**
 * Same ISR window as /pools/[slug], the homepage, and HOMEPAGE_POOLS_REVALIDATE_SECONDS.
 * The route handler repeats this as a literal: Next only treats `export const revalidate = <number>` as the segment config.
 */
export const SITEMAP_REVALIDATE_SECONDS = 900;

type SitemapEntry = {
  path: string;
  lastModified: string;
  changeFrequency: NonNullable<MetadataRoute.Sitemap[number]["changeFrequency"]>;
};

/** Public indexable pages on main: marketing home, pools, docs, FAQ, guides (pricing, learn, use cases) and blog, each with its last-modified date. */
export function publicSitemapEntries(buildTime = new Date().toISOString(), extra: SitemapEntry[] = []): SitemapEntry[] {
  const articles = listBlogArticles();
  const newestArticle = articles.map((article) => article.dateModified).sort().at(-1) ?? PUBLIC_COPY_UPDATED;
  return [
    // The homepage and pools list show live pool data: their content changes with every snapshot.
    { path: "/", lastModified: buildTime, changeFrequency: "daily" },
    { path: APP_ROUTES.rwaPairs, lastModified: buildTime, changeFrequency: "daily" },
    ...DOCS_PAGES.map((page) => ({ path: page.href, lastModified: PUBLIC_COPY_UPDATED, changeFrequency: "monthly" as const })),
    { path: FAQ_ROUTE, lastModified: FAQ_PAGE_UPDATED, changeFrequency: "monthly" },
    { path: MCP_ROUTE, lastModified: MCP_PAGE_UPDATED, changeFrequency: "monthly" },
    { path: AGENT_ROUTE, lastModified: AGENT_PAGE_UPDATED, changeFrequency: "monthly" },
    { path: LEGAL_ROUTES.terms, lastModified: TERMS_UPDATED, changeFrequency: "yearly" },
    { path: GUIDE_ROUTES.learn, lastModified: GUIDES_UPDATED, changeFrequency: "monthly" },
    ...GUIDE_PAGES.map((page) => ({ path: page.path, lastModified: page.updated, changeFrequency: "monthly" as const })),
    { path: BLOG_ROUTES.home, lastModified: newestArticle, changeFrequency: "weekly" },
    ...articles.map((article) => ({
      path: articleCanonicalPath(article.slug),
      lastModified: article.dateModified,
      changeFrequency: "monthly" as const,
    })),
    ...extra,
  ];
}

export function publicSitemapPaths(): string[] {
  return publicSitemapEntries().map((entry) => entry.path);
}

/**
 * Absolute sitemap URLs. A page with a translated pair (`coverage.ts`) is listed once per locale, each with the same
 * `xhtml:link` alternates (`en`, `zh-Hans`, `x-default`); an untranslated page is one English URL with no alternates.
 * A noindex translation (`NOINDEX`, today `/zh-hans/pools/*`) is omitted, and its English URL gets no alternates.
 */
export function toSitemapUrls(entries: SitemapEntry[], coverage: Coverage = COVERAGE): MetadataRoute.Sitemap {
  const base = getCanonicalSiteUrl();
  const absolute = (path: string) => (path === "/" ? base : `${base}${path}`);
  return entries.flatMap((entry) => {
    const locales = indexedLocalesFor(entry.path, coverage);
    const alternates = locales.length > 1
      ? { languages: { ...Object.fromEntries(locales.map((locale) => [LOCALE_HTML_LANG[locale], absolute(localizedPath(entry.path, locale))])), "x-default": absolute(entry.path) } }
      : undefined;
    return locales.map((locale) => ({
      url: absolute(localizedPath(entry.path, locale)),
      lastModified: entry.lastModified,
      changeFrequency: entry.changeFrequency,
      ...(alternates ? { alternates } : {}),
    }));
  });
}

/** Static pages plus `/pools/{slug}` from the cached snapshot, when it is available. */
export function buildPublicSitemap(buildTime: string, snapshot: HomepagePoolsSnapshot | null): MetadataRoute.Sitemap {
  return toSitemapUrls(publicSitemapEntries(buildTime, poolSitemapEntries(snapshot, buildTime)));
}

function xmlText(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function xmlAttr(value: string): string {
  return xmlText(value).replace(/"/g, "&quot;");
}

function lastModifiedValue(value: NonNullable<MetadataRoute.Sitemap[number]["lastModified"]>): string {
  return value instanceof Date ? value.toISOString() : value;
}

/**
 * Sitemap XML with the sitemap 0.9 element order: `loc`, `lastmod`, `changefreq`, `priority`, then other-namespace
 * elements (`xhtml:link`). Next's `sitemap.ts` serializer writes `xhtml:link` first. A schema-aware reader then
 * does not see `<lastmod>` on any URL that has alternates (every translated page, including `/zh-hans`).
 */
export function renderSitemapXml(entries: MetadataRoute.Sitemap): string {
  const hasAlternates = entries.some((item) => Object.keys(item.alternates?.languages ?? {}).length > 0);
  let content = '<?xml version="1.0" encoding="UTF-8"?>\n';
  content += '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"';
  content += hasAlternates ? ' xmlns:xhtml="http://www.w3.org/1999/xhtml">\n' : ">\n";
  for (const item of entries) {
    content += "<url>\n";
    content += `<loc>${xmlText(item.url)}</loc>\n`;
    if (item.lastModified) content += `<lastmod>${xmlText(lastModifiedValue(item.lastModified))}</lastmod>\n`;
    if (item.changeFrequency) content += `<changefreq>${item.changeFrequency}</changefreq>\n`;
    if (typeof item.priority === "number") content += `<priority>${item.priority}</priority>\n`;
    const languages = item.alternates?.languages;
    if (languages) {
      for (const [language, href] of Object.entries(languages)) {
        if (!href) continue;
        content += `<xhtml:link rel="alternate" hreflang="${xmlAttr(language)}" href="${xmlAttr(href)}" />\n`;
      }
    }
    content += "</url>\n";
  }
  content += "</urlset>\n";
  return content;
}

export const SITEMAP_INDEX_PATH = "/sitemap-index.xml";
export const SITEMAP_CHILD_PATH = "/sitemap-0.xml";

/** Newest `lastmod` among sitemap entries, for the sitemap index. */
export function sitemapIndexLastmod(entries: MetadataRoute.Sitemap): string | undefined {
  const stamps = entries.flatMap((entry) => {
    if (!entry.lastModified) return [];
    const value = lastModifiedValue(entry.lastModified);
    return Number.isFinite(Date.parse(value)) ? [value] : [];
  }).sort();
  return stamps.at(-1);
}

/**
 * Sitemap index XML (`sitemapindex` / `sitemap` / `loc` / `lastmod`) pointing at one or more child urlsets.
 */
export function renderSitemapIndexXml(
  children: readonly { loc: string; lastmod?: string }[],
): string {
  let content = '<?xml version="1.0" encoding="UTF-8"?>\n';
  content += '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n';
  for (const child of children) {
    content += "<sitemap>\n";
    content += `<loc>${xmlText(child.loc)}</loc>\n`;
    if (child.lastmod) content += `<lastmod>${xmlText(child.lastmod)}</lastmod>\n`;
    content += "</sitemap>\n";
  }
  content += "</sitemapindex>\n";
  return content;
}
