#!/usr/bin/env node
/**
 * Route parity between two running builds (e.g. main vs a branch): for every URL in the base build's sitemap plus a
 * fixed list of special paths, compare status, Location, <html lang>, <title>, canonical, robots meta, hreflang
 * alternates, og:locale, Vary and the names of cookies set. For XML (the sitemap) it compares the <loc> set and the
 * xhtml:link alternates instead of the page fields.
 *
 *   node scripts/route-parity.mjs http://127.0.0.1:3101 http://127.0.0.1:3102 [--expect path=status ...] [--json out.json]
 *
 * `--paths-from <sitemap url>` adds every <loc> path of another sitemap (e.g. production) to the probe list.
 * `--expect` asserts a status on the head build only (for paths that intentionally change, e.g. /zh-hans/* → 404).
 * Exit 1 on any difference that is not covered by an expectation. Read-only GETs against local servers.
 */
const [baseUrl, headUrl, ...rest] = process.argv.slice(2);
if (!baseUrl || !headUrl) {
  console.error("usage: route-parity.mjs <base> <head> [--expect path=status ...] [--json file]");
  process.exit(2);
}
const expectations = new Map();
let jsonOut = null;
const extraSitemaps = [];
for (let i = 0; i < rest.length; i++) {
  if (rest[i] === "--expect") {
    const [path, status] = rest[++i].split("=");
    expectations.set(path, Number(status));
  } else if (rest[i] === "--json") jsonOut = rest[++i];
  else if (rest[i] === "--paths-from") extraSitemaps.push(rest[++i]);
}

const SPECIAL = [
  "/", "/pools", "/rwa-pairs", "/app/rwa-pairs", "/use-cases", "/docs/yield-and-apr", "/app", "/app/rhc",
  "/app/position-performance", "/position-performance", "/ai", "/sign/abc", "/app/sign/abc", "/app/portfolio",
  "/app/portfolio?view=performance", "/app/portfolio/recovery", "/app/plan", "/app/ai", "/learn/", "/learn/nope",
  "/blog/nope", "/pools/nope", "/use-cases/nope", "/docs/nope", "/nope", "/a/b/c", "/en", "/en/learn", "/fr/learn",
  "/zh-hans", "/zh-hans/learn", "/zh-hans/learn/what-is-a-same-stock-lp-pool", "/zh-hans/learn/how-to-open-an-lp-position",
  "/zh-hans/learn/impermanent-loss-on-same-stock-pools", "/zh-hans/blog/lp-position-out-of-range", "/zh-hans/app/portfolio",
  "/zh-hans/pools/nope", "/zh-hans/fees", "/sitemap.xml", "/sitemap-index.xml", "/sitemap-0.xml", "/robots.txt", "/llms.txt", "/server.json",
  "/manifest.webmanifest", "/.well-known/mcp/server-card.json", "/favicon.ico", "/icon.svg", "/og.png",
  "/zh-hans/pools", "/zh-hans/app/rwa-pairs", "/zh-hans/blog", "/zh-hans/docs", "/zh-hans/terms", "/zh-hans/?x=1",
  "/zh-hans/faq", "/zh-hans/docs/fees", "/zh-hans/docs/nope", "/zh-hans/blog/nope", "/zh-hans/blog/dex-evolution",
  "/api/health", "/apix/learn", "/lumenx", "/en-us", "/app/rhc/x", "/app/sign/abc.def", "/sign/abc.def", "/app/sign/eyJhIjoxfQ.c2ln",
];

async function probe(origin, path) {
  const response = await fetch(new URL(path, origin), { redirect: "manual", headers: { "user-agent": "route-parity" } });
  const type = response.headers.get("content-type") ?? "";
  const text = type.includes("text/html") || type.includes("xml");
  const body = text ? await response.text() : (await response.arrayBuffer(), "");
  const html = type.includes("text/html") ? body : "";
  const pick = (re) => html.match(re)?.[1] ?? null;
  const location = response.headers.get("location");
  const hreflang = [...html.matchAll(/<link rel="alternate" hrefLang="([^"]+)" href="([^"]+)"/g)].map((m) => `${m[1]}=${m[2]}`).sort().join(" ") || null;
  const xml = type.includes("xml")
    ? `${[...body.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]).pathname).sort().join(" ")} | xhtml:link=${(body.match(/<xhtml:link/g) ?? []).length}`
    : null;
  const cookies = response.headers.getSetCookie().map((cookie) => cookie.split("=")[0]).sort().join(" ") || null;
  return {
    status: response.status,
    location: location ? location.replace(origin, "") : null,
    lang: pick(/<html[^>]*\slang="([^"]+)"/),
    title: pick(/<title>([^<]*)<\/title>/),
    canonical: pick(/<link rel="canonical" href="([^"]+)"/),
    robots: pick(/<meta name="robots" content="([^"]+)"/),
    hreflang,
    ogLocale: pick(/<meta property="og:locale" content="([^"]+)"/),
    xml,
    cookies,
    vary: response.headers.get("vary"),
  };
}

const sitemap = await (await fetch(new URL("/sitemap.xml", baseUrl))).text();
const locs = (xml) => [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]).pathname);
const extra = [];
for (const url of extraSitemaps) extra.push(...locs(await (await fetch(url)).text()));
const sitemapPaths = [...new Set([...locs(sitemap), ...extra])];
const pool = [...new Set([...sitemapPaths, ...SPECIAL])];
const firstPool = sitemapPaths.find((p) => p.startsWith("/pools/"));
if (firstPool) pool.push(`/zh-hans${firstPool}`);
const paths = [...new Set(pool)];

const rows = [];
let failures = 0;
for (const path of paths) {
  const [base, head] = await Promise.all([probe(baseUrl, path), probe(headUrl, path)]);
  const expected = expectations.get(path);
  const keys = ["status", "location", "lang", "title", "canonical", "robots", "hreflang", "ogLocale", "xml", "cookies", "vary"];
  const diff = keys.filter((key) => base[key] !== head[key]);
  let ok;
  if (expected !== undefined) ok = head.status === expected;
  else ok = diff.length === 0;
  if (!ok) failures++;
  rows.push({ path, ok, expected: expected ?? null, diff, base, head });
}

for (const row of rows) {
  const mark = row.ok ? "OK  " : "DIFF";
  const note = row.expected !== null ? ` (expect ${row.expected})` : "";
  console.log(`${mark} ${String(row.head.status).padEnd(3)} ${row.path}${note}${row.diff.length ? `  [${row.diff.join(",")}]` : ""}`);
  if (!row.ok) for (const key of row.diff) console.log(`       ${key}: ${JSON.stringify(row.base[key])} → ${JSON.stringify(row.head[key])}`);
}
console.log(`\n${rows.length} paths (${sitemapPaths.length} from sitemap), ${failures} unexpected differences`);
if (jsonOut) {
  const { writeFileSync } = await import("node:fs");
  writeFileSync(jsonOut, `${JSON.stringify(rows, null, 2)}\n`);
}
process.exit(failures ? 1 : 0);
