#!/usr/bin/env node
/**
 * Shared writer for the static `/sitemap-index.xml` and `/sitemap-0.xml` files in `public/`.
 * Post-build copies the prerendered `/sitemap.xml` body. Railway start refreshes the same files from the
 * live `/sitemap.xml` after ISR warmup, because the keyless build has no listed-pool snapshot.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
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

function atomicWrite(path, contents) {
  const tmp = `${path}.${process.pid}.tmp`;
  try {
    writeFileSync(tmp, contents);
    renameSync(tmp, path);
  } catch (error) {
    try { unlinkSync(tmp); } catch { /* temp file may not exist */ }
    throw error;
  }
}

/** Write both static sitemap files from one urlset. Used by postbuild and the Railway runtime refresh. */
export function writePublicSitemapsFromUrlset(urlset, publicDir = resolve(root, "public")) {
  if (!urlset.includes("<urlset")) throw new Error("sitemap body is not a urlset");
  mkdirSync(publicDir, { recursive: true });
  const child = urlset.endsWith("\n") ? urlset : `${urlset}\n`;
  const lastmod = newestLastmod(child) ?? null;
  atomicWrite(resolve(publicDir, "sitemap-0.xml"), child);
  atomicWrite(resolve(publicDir, "sitemap-index.xml"), indexXml(lastmod));
  return { childBytes: child.length, lastmod };
}

export function writePublicSitemaps(publicDir = resolve(root, "public")) {
  return writePublicSitemapsFromUrlset(urlsetXml(), publicDir);
}

/**
 * After ISR warmup, copy the live `/sitemap.xml` into the static public files.
 * A failed fetch or a non-urlset body keeps the build-time files.
 */
export async function refreshPublicSitemapsFromLive({
  baseUrl,
  publicDir = resolve(root, "public"),
  fetchImpl = fetch,
  log = () => {},
}) {
  try {
    const response = await fetchImpl(new URL("/sitemap.xml", baseUrl), { signal: AbortSignal.timeout(30_000) });
    if (!response.ok) {
      log(`sitemap-refresh skipped: sitemap answered ${response.status}`);
      return "skipped";
    }
    const xml = await response.text();
    if (!xml.includes("<urlset")) {
      log("sitemap-refresh skipped: sitemap body is not a urlset");
      return "skipped";
    }
    const result = writePublicSitemapsFromUrlset(xml, publicDir);
    log(`sitemap-refresh wrote ${JSON.stringify(result)}`);
    return "refreshed";
  } catch (error) {
    log(`sitemap-refresh failed: ${error instanceof Error ? error.message : "unexpected error"}`);
    return "failed";
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = writePublicSitemaps();
  process.stdout.write(`wrote public/sitemap-0.xml and public/sitemap-index.xml ${JSON.stringify(result)}\n`);
}
