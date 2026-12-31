import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Window } from "happy-dom";
import { describe, expect, it, vi } from "vitest";
import { renderSitemapIndexXml, renderSitemapXml, SITEMAP_CHILD_PATH } from "@/lib/public-sitemap";
import { CANONICAL_SITE_URL } from "@/lib/public-urls";
import {
  PLAIN_VARY,
  RSC_VARY_TOKENS,
  SITEMAP_CACHE_CONTROL,
  SITEMAP_CONTENT_TYPE,
  sitemapXmlResponse,
  varyHasRscToken,
} from "@/lib/sitemap-response";
import { GET as getSitemap } from "./sitemap.xml/route";
import { GET as getSitemapIndex } from "./sitemap-index.xml/route";
import { GET as getSitemap0 } from "./sitemap-0.xml/route";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/public-pools-snapshot", () => ({
  loadPublicListedSnapshot: async () => null,
}));

function parseXml(xml: string) {
  const window = new Window();
  const doc = new window.DOMParser().parseFromString(xml, "application/xml");
  expect(doc.querySelector("parsererror"), xml.slice(0, 200)).toBeNull();
  return doc;
}

function sitemapLocs(xml: string): string[] {
  return [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]!);
}

function sitemapLastmods(xml: string): string[] {
  return [...xml.matchAll(/<lastmod>([^<]+)<\/lastmod>/g)].map((match) => match[1]!);
}

describe("plain sitemap XML responses", () => {
  it("renders a valid urlset and sitemap index with the sitemaps.org namespace", () => {
    const urlset = renderSitemapXml([
      { url: CANONICAL_SITE_URL, lastModified: "2026-12-31T00:00:00.000Z", changeFrequency: "daily" },
    ]);
    const urlsetDoc = parseXml(urlset);
    expect(urlsetDoc.documentElement?.localName).toBe("urlset");
    expect(urlsetDoc.documentElement?.namespaceURI).toBe("http://www.sitemaps.org/schemas/sitemap/0.9");
    expect(sitemapLocs(urlset)).toEqual([CANONICAL_SITE_URL]);

    const index = renderSitemapIndexXml([
      { loc: `${CANONICAL_SITE_URL}${SITEMAP_CHILD_PATH}`, lastmod: "2026-12-31T00:00:00.000Z" },
    ]);
    const indexDoc = parseXml(index);
    expect(indexDoc.documentElement?.localName).toBe("sitemapindex");
    expect(indexDoc.documentElement?.namespaceURI).toBe("http://www.sitemaps.org/schemas/sitemap/0.9");
    expect(sitemapLocs(index)).toEqual([`${CANONICAL_SITE_URL}${SITEMAP_CHILD_PATH}`]);
  });

  it("serves /sitemap.xml, /sitemap-0.xml and /sitemap-index.xml as valid XML without RSC Vary", async () => {
    const sitemap = await getSitemap();
    const child = await getSitemap0();
    const index = await getSitemapIndex();
    for (const response of [sitemap, child, index]) {
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toBe(SITEMAP_CONTENT_TYPE);
      expect(response.headers.get("cache-control")).toBe(SITEMAP_CACHE_CONTROL);
      expect(response.headers.get("vary")).toBe(PLAIN_VARY);
      expect(varyHasRscToken(response.headers.get("vary"))).toBe(false);
      for (const token of RSC_VARY_TOKENS) {
        expect(response.headers.get("vary")?.toLowerCase()).not.toContain(token);
      }
    }

    const sitemapXml = await sitemap.text();
    const childXml = await child.text();
    const indexXml = await index.text();
    parseXml(sitemapXml);
    parseXml(childXml);
    parseXml(indexXml);
    expect(sitemapLocs(childXml)).toEqual(sitemapLocs(sitemapXml));
    expect(sitemapLastmods(childXml)).toEqual(sitemapLastmods(sitemapXml));
    expect(sitemapLocs(indexXml)).toEqual([`${CANONICAL_SITE_URL}${SITEMAP_CHILD_PATH}`]);
    expect(sitemapXml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
  });

  it("sets Cache-Control and Vary on the shared sitemap Response helper", async () => {
    const response = sitemapXmlResponse("<urlset/>");
    expect(response.headers.get("vary")).toBe("Accept-Encoding");
    expect(await response.text()).toBe("<urlset/>");
  });

  it("strips RSC Vary tokens in next.config headers, the Next proxy, and the start front proxy", () => {
    const nextConfig = readFileSync(resolve("next.config.ts"), "utf8");
    expect(nextConfig).toContain('source: "/sitemap.xml"');
    expect(nextConfig).toContain('source: "/sitemap-index.xml"');
    expect(nextConfig).toContain('source: "/sitemap-0.xml"');
    expect(nextConfig).toContain('{ key: "Vary", value: "Accept-Encoding" }');
    const proxy = readFileSync(resolve("src/proxy.ts"), "utf8");
    expect(proxy).toContain("plainVaryHeader");
    expect(proxy).toContain("isPlainCrawlerFile");
    expect(readFileSync(resolve("src/lib/plain-crawler-proxy.ts"), "utf8")).toContain("plainCrawlerVary");
    expect(readFileSync(resolve("scripts/plain-next-start.ts"), "utf8")).toContain("listenPlainCrawlerProxy");
    expect(readFileSync(resolve("scripts/railway-web-start.ts"), "utf8")).toContain("listenPlainCrawlerProxy");
  });
});
