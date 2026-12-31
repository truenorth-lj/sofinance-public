import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { COVERAGE, NOINDEX } from "@/i18n/coverage";
import { localizedPath } from "@/i18n/routing";
import { articleCanonicalPath, listBlogArticles } from "@/lib/blog";
import { DOCS_PAGES } from "@/lib/docs-nav";
import { GUIDE_PAGES } from "@/lib/guides";
import { APP_ROUTES, BLOG_ROUTES, CANONICAL_SITE_URL, FAQ_ROUTE, GUIDE_ROUTES, LEGAL_ROUTES, MCP_ROUTE } from "@/lib/public-urls";
import { SITEMAP_REVALIDATE_SECONDS, PUBLIC_COPY_UPDATED, MCP_PAGE_UPDATED, FAQ_PAGE_UPDATED, TERMS_UPDATED, publicSitemapEntries, publicSitemapPaths, renderSitemapXml, toSitemapUrls, buildPublicSitemap } from "@/lib/public-sitemap";
import { localizedAlternates } from "@/lib/seo";
import { config as proxyConfig } from "@/proxy";
import robots, { AI_CRAWLER_USER_AGENTS } from "./robots";
import type { HomepagePool, HomepagePoolsSnapshot } from "@/lib/homepage-pools";
import { HSOL_MINT, NATIVE_SOL_MINT, USDC_MINT, USDT_MINT } from "@/lib/rwa-allowlist";
import { poolSitemapEntries } from "@/lib/public-pool-pages";

function docsHrefsFromAppDir(root = resolve("src/app/[locale]/docs")): string[] {
  const hrefs: string[] = [];
  const walk = (dir: string, url: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path, `${url}/${name}`);
      else if (name === "page.tsx") hrefs.push(url);
    }
  };
  walk(root, "/docs");
  return hrefs.sort();
}

describe("SEO metadata routes", () => {
  const originalAppUrl = process.env.NEXT_PUBLIC_APP_URL;

  afterEach(() => {
    if (originalAppUrl === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
    else process.env.NEXT_PUBLIC_APP_URL = originalAppUrl;
  });

  it("indexes the homepage, RWA pairs, every docs page, the FAQ, every guide page, and every blog article", () => {
    delete process.env.NEXT_PUBLIC_APP_URL;
    const guidePaths = [GUIDE_ROUTES.learn, ...GUIDE_PAGES.map((page) => page.path)];
    expect(guidePaths).toEqual([
      "/learn",
      "/fees",
      "/learn/what-is-a-same-stock-lp-pool",
      "/learn/how-to-open-an-lp-position",
      "/learn/impermanent-loss-on-same-stock-pools",
      "/use-cases/tsla-same-stock-lp",
      "/use-cases/spcx-same-stock-lp",
    ]);
    const blogPaths = [BLOG_ROUTES.home, ...listBlogArticles().map((article) => articleCanonicalPath(article.slug))];
    expect(publicSitemapPaths()).toEqual([
      "/",
      APP_ROUTES.rwaPairs,
      ...DOCS_PAGES.map((page) => page.href),
      FAQ_ROUTE,
      MCP_ROUTE,
      LEGAL_ROUTES.terms,
      ...guidePaths,
      ...blogPaths,
    ]);
    expect(docsHrefsFromAppDir()).toEqual([...DOCS_PAGES.map((page) => page.href)].sort());
    expect(blogPaths).toContain("/blog");
    expect(blogPaths).toContain("/blog/dex-evolution");
    expect(blogPaths).toContain("/blog/xstocks-xpoints");
    expect(blogPaths).toContain("/blog/competitor-comparison");

    const all = toSitemapUrls(publicSitemapEntries()).map((entry) => entry.url);
    // Translated pages (coverage.ts) are listed again at their /zh-hans URL, right after the English one.
    expect(all.filter((url) => url.includes("/zh-hans")).sort()).toEqual(COVERAGE["zh-hans"].filter((rule) => !rule.endsWith("/*")).map((path) => path === "/" ? `${CANONICAL_SITE_URL}/zh-hans` : `${CANONICAL_SITE_URL}/zh-hans${path}`).sort());
    all.forEach((url, index) => {
      if (url.includes("/zh-hans")) expect(all[index - 1], url).toBe(url.replace("/zh-hans", ""));
    });
    const urls = all.filter((url) => !url.includes("/zh-hans"));
    expect(urls).toEqual([
      CANONICAL_SITE_URL,
      `${CANONICAL_SITE_URL}/pools`,
      ...DOCS_PAGES.map((page) => `${CANONICAL_SITE_URL}${page.href}`),
      `${CANONICAL_SITE_URL}/faq`,
      `${CANONICAL_SITE_URL}/mcp`,
      `${CANONICAL_SITE_URL}/terms`,
      ...guidePaths.map((path) => `${CANONICAL_SITE_URL}${path}`),
      ...blogPaths.map((path) => `${CANONICAL_SITE_URL}${path}`),
    ]);
    expect(urls).toContain(`${CANONICAL_SITE_URL}/terms`);
    expect(urls.join("\n")).not.toMatch(/\/api\/|\/app\/sign|\/app\/plan|\/position-performance/);
  });

  it("gives every sitemap entry a real lastModified date", () => {
    delete process.env.NEXT_PUBLIC_APP_URL;
    const entries = toSitemapUrls(publicSitemapEntries());
    for (const entry of entries) {
      expect(entry.lastModified, entry.url).toBeTruthy();
      expect(Number.isFinite(Date.parse(String(entry.lastModified))), entry.url).toBe(true);
    }
    const byUrl = new Map(entries.map((entry) => [entry.url, entry]));
    expect(byUrl.get(`${CANONICAL_SITE_URL}/faq`)?.lastModified).toBe(FAQ_PAGE_UPDATED);
    expect(FAQ_PAGE_UPDATED).toBe("2026-12-09");
    expect(MCP_PAGE_UPDATED).toBe("2026-12-09");
    expect(byUrl.get(`${CANONICAL_SITE_URL}/mcp`)?.lastModified).toBe(MCP_PAGE_UPDATED);
    expect(byUrl.get(`${CANONICAL_SITE_URL}/terms`)?.lastModified).toBe(TERMS_UPDATED);
    expect(byUrl.get(`${CANONICAL_SITE_URL}/docs/fee-apr`)?.lastModified).toBe(PUBLIC_COPY_UPDATED);
    for (const article of listBlogArticles()) {
      expect(byUrl.get(`${CANONICAL_SITE_URL}${articleCanonicalPath(article.slug)}`)?.lastModified).toBe(article.dateModified);
    }
    expect(entries.map((entry) => entry.url).join("\n")).not.toContain("yield-and-apr");
  });

  it("emits <lastmod> before xhtml:link on every sitemap URL, and no hreflang to noindex pool pages", () => {
    delete process.env.NEXT_PUBLIC_APP_URL;
    const fixed = "2026-11-29T00:00:00.000Z";
    const entries = toSitemapUrls(publicSitemapEntries(fixed, [
      { path: "/pools/tsla-tslax", lastModified: fixed, changeFrequency: "daily" },
    ]));
    const xml = renderSitemapXml(entries);
    const blocks = [...xml.matchAll(/<url>([\s\S]*?)<\/url>/g)].map((match) => match[1] ?? "");
    expect(blocks).toHaveLength(entries.length);
    expect(blocks.length).toBeGreaterThan(0);
    for (const block of blocks) {
      const loc = block.match(/<loc>([^<]+)<\/loc>/)?.[1] ?? block;
      const lastmodAt = block.indexOf("<lastmod>");
      const linkAt = block.indexOf("<xhtml:link");
      const changeAt = block.indexOf("<changefreq>");
      expect(lastmodAt, loc).toBeGreaterThan(block.indexOf("</loc>"));
      const lastmod = block.match(/<lastmod>([^<]+)<\/lastmod>/)?.[1];
      expect(lastmod, loc).toBeTruthy();
      expect(Number.isFinite(Date.parse(lastmod ?? "")), `${loc} ${lastmod}`).toBe(true);
      expect(changeAt, loc).toBeGreaterThan(lastmodAt);
      if (linkAt !== -1) expect(linkAt, loc).toBeGreaterThan(changeAt);
    }
    const pool = blocks.find((block) => block.includes(`${CANONICAL_SITE_URL}/pools/tsla-tslax</loc>`));
    expect(pool).toContain(`<lastmod>${fixed}</lastmod>`);
    expect(pool).not.toContain("xhtml:link");
    expect(pool).not.toContain("/zh-hans/pools/");
    for (const path of ["/", "/pools", "/faq", "/learn", "/blog", "/use-cases/tsla-same-stock-lp"]) {
      const loc = path === "/" ? CANONICAL_SITE_URL : `${CANONICAL_SITE_URL}${path}`;
      const block = blocks.find((each) => each.includes(`<loc>${loc}</loc>`));
      expect(block, loc).toContain('hreflang="zh-Hans"');
      expect(block, loc).toContain(`<lastmod>`);
      const zh = path === "/" ? `${CANONICAL_SITE_URL}/zh-hans` : `${CANONICAL_SITE_URL}/zh-hans${path}`;
      expect(blocks.some((each) => each.includes(`<loc>${zh}</loc>`) && each.includes("<lastmod>")), zh).toBe(true);
    }
    const escaped = renderSitemapXml([{
      url: "https://sofinancelab.xyz/faq?a=1&b=2",
      lastModified: new Date("2026-10-30T00:00:00.000Z"),
      changeFrequency: "monthly",
      alternates: { languages: { en: "https://sofinancelab.xyz/faq?a=1&b=2" } },
    }]);
    expect(escaped).toContain("a=1&amp;b=2");
    expect(escaped.indexOf("<lastmod>2026-10-30T00:00:00.000Z</lastmod>")).toBeLessThan(escaped.indexOf("<xhtml:link"));
  });

  it("does not point hreflang at a noindex localized route, while indexable pages keep theirs", () => {
    delete process.env.NEXT_PUBLIC_APP_URL;
    for (const rule of NOINDEX["zh-hans"]) {
      const path = rule.endsWith("/*") ? `${rule.slice(0, -2)}/example-slug` : rule;
      expect(localizedAlternates(path, "en"), path).toEqual({ canonical: path });
      expect(localizedAlternates(path, "zh-hans"), path).toEqual({ canonical: localizedPath(path, "zh-hans") });
      const xml = renderSitemapXml(toSitemapUrls([
        { path, lastModified: "2026-11-29T00:00:00.000Z", changeFrequency: "daily" },
      ]));
      expect(xml, path).not.toContain(`/zh-hans${path}`);
      expect(xml, path).toContain("<lastmod>2026-11-29T00:00:00.000Z</lastmod>");
      expect(xml, path).not.toContain("xhtml:link");
    }
    expect(localizedAlternates("/pools", "en")).toEqual({
      canonical: "/pools",
      languages: { en: "/pools", "zh-Hans": "/zh-hans/pools", "x-default": "/pools" },
    });
    expect(localizedAlternates("/", "zh-hans").languages).toMatchObject({ en: "/", "zh-Hans": "/zh-hans" });
  });

  it("allows crawlers, blocks /api/, names AI crawlers, and points at the production sitemap", () => {
    delete process.env.NEXT_PUBLIC_APP_URL;
    const allowPublic = { allow: "/", disallow: ["/api/", "/lumen/"] };
    expect(robots()).toEqual({
      rules: [
        { userAgent: "*", ...allowPublic },
        { userAgent: [...AI_CRAWLER_USER_AGENTS], ...allowPublic },
      ],
      sitemap: [`${CANONICAL_SITE_URL}/sitemap.xml`, `${CANONICAL_SITE_URL}/sitemap-index.xml`],
      host: CANONICAL_SITE_URL,
    });
    expect(AI_CRAWLER_USER_AGENTS).toEqual(expect.arrayContaining([
      "GPTBot", "OAI-SearchBot", "ChatGPT-User", "ClaudeBot", "Claude-SearchBot",
      "PerplexityBot", "Google-Extended", "Applebot-Extended",
    ]));
  });

  it("runs the proxy on sitemap, robots.txt and llms.txt so RSC Vary can be stripped, without locale rewrites", () => {
    const matcher = proxyConfig.matcher.join(" ");
    expect(matcher).toContain("/sitemap.xml");
    expect(matcher).toContain("/sitemap-index.xml");
    expect(matcher).toContain("/sitemap-0.xml");
    expect(matcher).toContain("/llms.txt");
    expect(matcher).toContain("/robots.txt");
    const proxySource = readFileSync(resolve("src/proxy.ts"), "utf8");
    expect(proxySource).toContain("isPlainCrawlerFile");
    expect(proxySource).toContain("plainCrawlerResponse");
  });

  it("appends /pools/{slug} sitemap extras without changing the static public set", () => {
    delete process.env.NEXT_PUBLIC_APP_URL;
    const extra = [
      { path: "/pools/tsla-tslax", lastModified: "2026-11-20T00:00:00.000Z", changeFrequency: "daily" as const },
      { path: "/pools/tsla-tslax-meteora", lastModified: "2026-11-20T00:00:00.000Z", changeFrequency: "daily" as const },
    ];
    const paths = publicSitemapEntries("2026-11-20T00:00:00.000Z", extra).map((entry) => entry.path);
    expect(paths).toContain("/pools/tsla-tslax");
    expect(paths).toContain("/pools/tsla-tslax-meteora");
    expect(publicSitemapPaths()).not.toContain("/pools/tsla-tslax");
    const urls = toSitemapUrls(publicSitemapEntries("2026-11-20T00:00:00.000Z", extra)).map((entry) => entry.url);
    expect(urls).toContain(`${CANONICAL_SITE_URL}/pools/tsla-tslax`);
    expect(urls).toContain(`${CANONICAL_SITE_URL}/pools/tsla-tslax-meteora`);
  });

  it("includes SOL/hSOL sitemap slugs from the same isPublicSeoPool source as the public pages", () => {
    delete process.env.NEXT_PUBLIC_APP_URL;
    const pool = (
      extra: Partial<HomepagePool> & Pick<HomepagePool, "key" | "protocol" | "poolAddress" | "symbolA" | "symbolB" | "mintA" | "mintB">,
    ): HomepagePool => ({
      chain: "solana",
      pairLabel: `${extra.symbolA}/${extra.symbolB}`,
      nameA: extra.symbolA,
      nameB: extra.symbolB,
      feeTierBps: 1,
      tvlUsd: 50_000,
      volume24hUsd: 2_000,
      poolFeeApr24hPct: 12,
      ...extra,
    });
    const ray = pool({
      key: "solana:sol-hsol-raydium",
      protocol: "raydium-clmm",
      poolAddress: "51V5bAPGaz3vj4SiJeoLGNzAQNxGr4Vps8gSBKmSZx71",
      symbolA: "SOL",
      symbolB: "hSOL",
      mintA: NATIVE_SOL_MINT,
      mintB: HSOL_MINT,
    });
    const met = pool({
      key: "solana:sol-hsol-meteora",
      protocol: "meteora-dlmm",
      poolAddress: "6a7EnjAoiRBbminKkWPdytMFFf5ogjLutqwpvAVyZ89j",
      symbolA: "hSOL",
      symbolB: "SOL",
      mintA: HSOL_MINT,
      mintB: NATIVE_SOL_MINT,
    });
    const stock = pool({
      key: "solana:tsla-raydium",
      protocol: "raydium-clmm",
      poolAddress: "tsla-raydium",
      symbolA: "TSLAx",
      symbolB: "TSLA",
      mintA: "tslax-mint",
      mintB: "tsla-mint",
      feeTierBps: 25,
    });
    const stable = pool({
      key: "solana:usdc-usdt",
      protocol: "raydium-clmm",
      poolAddress: "usdc-usdt-pool",
      symbolA: "USDC",
      symbolB: "USDT",
      mintA: USDC_MINT,
      mintB: USDT_MINT,
    });
    const snapshot: HomepagePoolsSnapshot = {
      pools: [ray, met, stock, stable],
      apr7d: { [ray.key]: 20, [met.key]: 15, [stock.key]: 10, [stable.key]: 40 },
      updated: [],
    };
    const extra = poolSitemapEntries(snapshot, "2026-11-26T00:00:00.000Z");
    const paths = publicSitemapEntries("2026-11-26T00:00:00.000Z", extra).map((entry) => entry.path);
    expect(paths).toEqual(expect.arrayContaining(["/pools/sol-hsol", "/pools/sol-hsol-meteora", "/pools/tsla-tslax"]));
    expect(paths).not.toContain("/pools/usdc-usdt");
    const sitemapSource = readFileSync(resolve("src/lib/public-sitemap.ts"), "utf8");
    expect(sitemapSource).toContain("poolSitemapEntries");
    expect(readFileSync(resolve("src/app/sitemap.xml/route.ts"), "utf8")).toContain("loadPublicSitemapEntries");
    expect(readFileSync(resolve("src/lib/load-public-sitemap.ts"), "utf8")).toContain("buildPublicSitemap");
    const pagesSource = readFileSync(resolve("src/lib/public-pool-slugs.ts"), "utf8");
    expect(pagesSource).toMatch(/snapshot\.pools\.filter\(isPublicSeoPool\)/);
  });

  it("serves /sitemap.xml as UTF-8 XML", () => {
    // The route pulls in the server-only snapshot loader, so assert the header on the route source.
    const routeSource = readFileSync(resolve("src/app/sitemap.xml/route.ts"), "utf8");
    expect(routeSource).toContain("sitemapXmlResponse");
    expect(readFileSync(resolve("src/lib/sitemap-response.ts"), "utf8")).toContain('"application/xml; charset=utf-8"');
    const xml = renderSitemapXml(buildPublicSitemap(new Date().toISOString(), null));
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(xml).toContain("/blog/anthropic-ant-record-close-xstocks-frxusd-same-stock-lp</loc>");
  });

  it("exports an ISR revalidate window so /sitemap.xml can pick up new pool slugs without a redeploy", () => {
    // Next only treats `export const revalidate = <number>` as the route segment config.
    expect(SITEMAP_REVALIDATE_SECONDS).toBe(900);
    const sitemapSource = readFileSync(resolve("src/app/sitemap.xml/route.ts"), "utf8");
    expect(sitemapSource).toContain(`export const revalidate = ${SITEMAP_REVALIDATE_SECONDS}`);
    expect(sitemapSource).not.toMatch(/force-dynamic/);
    const snapshotSource = readFileSync(resolve("src/lib/homepage-pools-snapshot.ts"), "utf8");
    const snapshotWindow = snapshotSource.match(/export const HOMEPAGE_POOLS_REVALIDATE_SECONDS = (\d+)/);
    expect(Number(snapshotWindow?.[1])).toBe(SITEMAP_REVALIDATE_SECONDS);
    const poolPageSource = readFileSync(resolve("src/app/[locale]/pools/[slug]/page.tsx"), "utf8");
    expect(poolPageSource).toMatch(/export const revalidate = 900\b/);
  });
});
