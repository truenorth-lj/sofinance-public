#!/usr/bin/env node
/**
 * Post-build: write `/sitemap-index.xml` and `/sitemap-0.xml` into `public/` so `next start` serves them
 * as static files (no Next.js RSC `Vary` values). Copies the prerendered `/sitemap.xml` body when present;
 * otherwise writes a valid urlset of the static public pages. Railway builds have no runtime secrets, so
 * pool URLs appear only when the build itself could read the listed-pool snapshot.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const ORIGIN = "https://sofinancelab.xyz";
const CHILD_PATH = "/sitemap-0.xml";
const prerendered = resolve(root, ".next/server/app/sitemap.xml.body");

const FALLBACK_URLSET = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
<url>
<loc>${ORIGIN}</loc>
</url>
<url>
<loc>${ORIGIN}/pools</loc>
</url>
</urlset>
`;

function urlsetXml() {
  if (!existsSync(prerendered)) return FALLBACK_URLSET;
  const xml = readFileSync(prerendered, "utf8");
  return xml.includes("<urlset") ? xml : FALLBACK_URLSET;
}

function newestLastmod(xml) {
  const stamps = [...xml.matchAll(/<lastmod>([^<]+)<\/lastmod>/g)].map((match) => match[1]).filter((value) => Number.isFinite(Date.parse(value))).sort();
  return stamps.at(-1);
}

function indexXml(lastmod) {
  const lastmodLine = lastmod ? `<lastmod>${lastmod}</lastmod>\n` : "";
  return `<?xml version="1.0" encoding="UTF-8"?>
<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
<sitemap>
<loc>${ORIGIN}${CHILD_PATH}</loc>
${lastmodLine}</sitemap>
</sitemapindex>
`;
}

export function writePublicSitemaps(publicDir = resolve(root, "public")) {
  mkdirSync(publicDir, { recursive: true });
  const child = urlsetXml();
  writeFileSync(resolve(publicDir, "sitemap-0.xml"), child);
  writeFileSync(resolve(publicDir, "sitemap-index.xml"), indexXml(newestLastmod(child)));
  return { childBytes: child.length, lastmod: newestLastmod(child) ?? null };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = writePublicSitemaps();
  process.stdout.write(`wrote public/sitemap-0.xml and public/sitemap-index.xml ${JSON.stringify(result)}\n`);
}
