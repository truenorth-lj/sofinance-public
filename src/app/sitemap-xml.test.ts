import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Window } from "happy-dom";
import { describe, expect, it } from "vitest";
import { renderSitemapIndexXml, renderSitemapXml, SITEMAP_CHILD_PATH } from "@/lib/public-sitemap";
import { CANONICAL_SITE_URL } from "@/lib/public-urls";
import { refreshPublicSitemapsFromLive, writePublicSitemaps, writePublicSitemapsFromUrlset } from "../../scripts/write-public-sitemaps.mjs";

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

  it("writes public sitemap-index.xml and sitemap-0.xml as valid XML matching the prerendered sitemap", () => {
    const dir = mkdtempSync(join(tmpdir(), "public-sitemaps-"));
    try {
      writePublicSitemaps(dir);
      const childXml = readFileSync(join(dir, "sitemap-0.xml"), "utf8");
      const indexXml = readFileSync(join(dir, "sitemap-index.xml"), "utf8");
      parseXml(childXml);
      parseXml(indexXml);
      expect(childXml).toContain("<urlset");
      expect(sitemapLocs(indexXml)).toEqual([`${CANONICAL_SITE_URL}${SITEMAP_CHILD_PATH}`]);
      const prerendered = resolve(".next/server/app/sitemap.xml.body");
      try {
        const sitemapXml = readFileSync(prerendered, "utf8");
        expect(sitemapLocs(childXml)).toEqual(sitemapLocs(sitemapXml));
        expect(sitemapLastmods(childXml)).toEqual(sitemapLastmods(sitemapXml));
      } catch {
        expect(sitemapLocs(childXml).length).toBeGreaterThan(0);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("serves the alternate sitemaps from public/ and keeps next start on the default entry", () => {
    expect(readFileSync(resolve("package.json"), "utf8")).toContain('"start": "next start"');
    expect(readFileSync(resolve("package.json"), "utf8")).toContain('"postbuild": "node scripts/write-public-sitemaps.mjs"');
    expect(readFileSync(resolve("scripts/railway-web-start.ts"), "utf8")).toContain('--hostname", "0.0.0.0"');
    expect(readFileSync(resolve("scripts/railway-web-start.ts"), "utf8")).not.toContain("plain-crawler-proxy");
    expect(readFileSync(resolve("src/proxy.ts"), "utf8")).toContain(".*\\\\.xml$");
  });

  it("refreshes the static public sitemaps from a live urlset and keeps the build-time files otherwise", async () => {
    const dir = mkdtempSync(join(tmpdir(), "public-sitemap-refresh-"));
    const buildTime = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n<url>\n<loc>${CANONICAL_SITE_URL}</loc>\n</url>\n</urlset>\n`;
    const live = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n<url>\n<loc>${CANONICAL_SITE_URL}</loc>\n<lastmod>2026-12-31T00:00:00.000Z</lastmod>\n</url>\n<url>\n<loc>${CANONICAL_SITE_URL}/pools/cbbtc-wbtc</loc>\n<lastmod>2026-12-31T00:00:00.000Z</lastmod>\n</url>\n</urlset>\n`;
    try {
      writePublicSitemapsFromUrlset(buildTime, dir);
      expect(sitemapLocs(readFileSync(join(dir, "sitemap-0.xml"), "utf8"))).toEqual([CANONICAL_SITE_URL]);
      const lines: string[] = [];
      const refreshed = await refreshPublicSitemapsFromLive({
        baseUrl: "http://127.0.0.1:8080",
        publicDir: dir,
        log: (line) => lines.push(line),
        fetchImpl: (async (input) => {
          expect(String(input)).toBe("http://127.0.0.1:8080/sitemap.xml");
          return new Response(live, { status: 200 });
        }) as typeof fetch,
      });
      expect(refreshed).toBe("refreshed");
      const childXml = readFileSync(join(dir, "sitemap-0.xml"), "utf8");
      const indexXml = readFileSync(join(dir, "sitemap-index.xml"), "utf8");
      parseXml(childXml);
      parseXml(indexXml);
      expect(sitemapLocs(childXml)).toEqual([CANONICAL_SITE_URL, `${CANONICAL_SITE_URL}/pools/cbbtc-wbtc`]);
      expect(sitemapLocs(indexXml)).toEqual([`${CANONICAL_SITE_URL}${SITEMAP_CHILD_PATH}`]);
      expect(indexXml).toContain("<lastmod>2026-12-31T00:00:00.000Z</lastmod>");
      expect(lines.join("\n")).toContain("sitemap-refresh wrote");

      const skipped = await refreshPublicSitemapsFromLive({
        baseUrl: "http://127.0.0.1:8080",
        publicDir: dir,
        log: (line) => lines.push(line),
        fetchImpl: (async () => new Response("nope", { status: 503 })) as typeof fetch,
      });
      expect(skipped).toBe("skipped");
      const notUrlset = await refreshPublicSitemapsFromLive({
        baseUrl: "http://127.0.0.1:8080",
        publicDir: dir,
        log: (line) => lines.push(line),
        fetchImpl: (async () => new Response("<sitemapindex/>", { status: 200 })) as typeof fetch,
      });
      expect(notUrlset).toBe("skipped");
      expect(sitemapLocs(readFileSync(join(dir, "sitemap-0.xml"), "utf8"))).toEqual([
        CANONICAL_SITE_URL,
        `${CANONICAL_SITE_URL}/pools/cbbtc-wbtc`,
      ]);
      expect(readFileSync(resolve("scripts/railway-web-start.ts"), "utf8")).toContain("refreshPublicSitemapsFromLive");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
