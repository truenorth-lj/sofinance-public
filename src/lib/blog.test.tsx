import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { publicSitemapEntries, publicSitemapPaths, renderSitemapXml, toSitemapUrls } from "@/lib/public-sitemap";
import BlogIndexPage from "@/app/[locale]/blog/page";
import { BlogMarkdown } from "@/components/blog/blog-markdown";
import { BlogArticleView } from "@/components/blog/blog-article-view";
import { englishCopyViolations } from "@/i18n/lint/copy-rules";
import { buildLlmsTxt } from "@/lib/llms-txt";
import {
  BLOG_ORGANIZATION,
  blogArticleJsonLd,
  blogArticleMetadata,
  blogTimeProps,
  formatBlogDate,
  getBlogArticle,
  getPublicPngSize,
  listBlogArticles,
} from "./blog";

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://sofinancelab.xyz");
});
afterEach(() => vi.unstubAllEnvs());

describe("blog content", () => {
  const articles = listBlogArticles();
  const first = getBlogArticle("dex-evolution");

  it("publishes dex-evolution with crawlable title, description, date, and hero", () => {
    expect(first).not.toBeNull();
    expect(first?.title).toBe(
      "From x·y=k to Oracle Pools: How On-Chain Market Making Learned to Live With Negative Gamma",
    );
    expect(first?.description).toMatch(/Constant-product AMMs/);
    expect(first?.datePublished).toBe("2026-10-23");
    expect(first?.dateModified).toBe("2026-10-23");
    expect(first?.hero.src).toBe("/blog/dex-evolution/hero-evolution.png");
    expect(first?.hero.alt).toBe("Three stages of on-chain market making");
    expect(first?.body).toContain("Every DEX liquidity provider is quietly running a trade.");
    expect(first?.body).toContain("| Approach | Price source | How liquidity moves |");
    expect(first?.body).not.toContain("Editor note");
    expect(articles.map((article) => article.slug)).toContain("dex-evolution");
  });

  it("never attributes an article to a person", () => {
    const blob = [
      readFileSync(resolve("src/lib/blog.ts"), "utf8"),
      readFileSync(resolve("content/blog/dex-evolution.md"), "utf8"),
      readFileSync(resolve("content/blog/competitor-comparison.md"), "utf8"),
      readFileSync(resolve("src/components/blog/blog-article-view.tsx"), "utf8"),
    ].join("\n");
    expect(blob).not.toMatch(/author:\s*["'][^"']+["']/i);
    expect(BLOG_ORGANIZATION).toBe("SoFinance");
    expect(first && blogArticleJsonLd(first)).toMatchObject({
      "@graph": [
        {
          "@type": "BlogPosting",
          author: { "@type": "Organization", name: "SoFinance" },
          publisher: { "@type": "Organization", name: "SoFinance" },
        },
        { "@type": "BreadcrumbList" },
      ],
    });
  });

  it("emits article metadata, canonical URL, OG image, and a large Twitter card", () => {
    expect(first).not.toBeNull();
    const metadata = blogArticleMetadata(first!);
    expect(metadata.alternates).toEqual({
      canonical: "https://sofinancelab.xyz/blog/dex-evolution",
      languages: { en: "/blog/dex-evolution", "zh-Hans": "/zh-hans/blog/dex-evolution", "x-default": "/blog/dex-evolution" },
    });
    expect(metadata.openGraph).toMatchObject({
      type: "article",
      url: "https://sofinancelab.xyz/blog/dex-evolution",
      images: [
        {
          url: "https://sofinancelab.xyz/blog/dex-evolution/hero-evolution.png",
          alt: "Three stages of on-chain market making",
        },
      ],
    });
    expect(metadata.twitter).toMatchObject({
      card: "summary_large_image",
      images: ["https://sofinancelab.xyz/blog/dex-evolution/hero-evolution.png"],
    });
  });

  it("renders the comparison as a real HTML table and figures for article images", () => {
    expect(first).not.toBeNull();
    const html = renderToStaticMarkup(<BlogMarkdown body={first!.body} />);
    expect(html).toContain("<table");
    expect(html).toContain("<th");
    expect(html).not.toContain("<p class=\"mt-4 first:mt-0\"><figure");
    expect(html).toContain("How liquidity moves");
    expect(html).toContain("Metric active pools");
    expect(html).toContain("<figure");
    expect(html).toContain("<figcaption");
    expect(html).toContain("payoff-gamma.png");
    expect(html).toContain("liquidity-behavior.png");
    expect(html).toContain("comparison-table.png");
    expect(html).toContain('href="/pools?ref=x-article"');
  });

  it("publishes competitor-comparison with crawlable title, hero PNG, and an honest swap-fee disclosure", () => {
    const article = getBlogArticle("competitor-comparison");
    expect(article).not.toBeNull();
    expect(article?.title).toMatch(/Zero performance fee/);
    expect(article?.datePublished).toBe("2026-11-13");
    expect(article?.dateModified).toBe("2026-11-14");
    expect(article?.hero.src).toBe("/blog/competitor-comparison/comparison-table.png");
    expect(article?.hero.alt).toMatch(/Comparison table/);
    expect(article?.body).toContain("10 basis points (0.10%)");
    expect(article?.body).toContain("We also do not auto-rebalance");
    expect(getPublicPngSize(article!.hero.src)).toEqual({ width: 1600, height: 772 });
    expect(articles.map((item) => item.slug)).toContain("competitor-comparison");
  });

  it("publishes the LP guide with a hero PNG and FAQPage JSON-LD built from its faq frontmatter", () => {
    const article = getBlogArticle("how-to-provide-liquidity-raydium-orca-meteora");
    expect(article).not.toBeNull();
    expect(article?.datePublished).toBe("2026-11-20");
    expect(getPublicPngSize(article!.hero.src)).toEqual({ width: 1600, height: 900 });
    expect(article?.faq).toHaveLength(8);
    for (const item of article!.faq) {
      expect(article?.body).toContain(`### ${item.question}`);
    }
    expect(article?.body).toContain("Fees not guaranteed");
    expect(article?.body).not.toMatch(/\b(earn|yield|apy|backtest|risk-free|auto-rebalance|re-center)\b/i);
    const poolCta = "[See this pool's fee estimate →](/pools/tsla-tslax?utm_source=blog&utm_medium=cta&utm_content=how-to-provide-liquidity-raydium-orca-meteora)";
    expect(article?.body).toContain(poolCta);
    expect(article!.body.split(poolCta).length - 1).toBe(2);
    const graph = blogArticleJsonLd(article!)["@graph"] as Array<Record<string, unknown>>;
    const faqPage = graph.find((node) => node["@type"] === "FAQPage");
    expect(faqPage?.["@id"]).toBe(
      "https://sofinancelab.xyz/blog/how-to-provide-liquidity-raydium-orca-meteora#faq",
    );
    expect((faqPage?.mainEntity as unknown[]).length).toBe(8);
  });

  it("omits FAQPage JSON-LD when an article has no faq frontmatter", () => {
    const graph = blogArticleJsonLd(getBlogArticle("dex-evolution")!)["@graph"] as Array<Record<string, unknown>>;
    expect(graph.map((node) => node["@type"])).toEqual(["BlogPosting", "BreadcrumbList"]);
  });

  it("reads PNG dimensions from public files and formats dates without locale drift", () => {
    expect(getPublicPngSize("/blog/dex-evolution/hero-evolution.png")).toEqual({ width: 1500, height: 600 });
    expect(formatBlogDate("2026-10-23")).toBe("October 23, 2026");
    expect(blogTimeProps("2026-10-23")).toEqual({ datetime: "2026-10-23" });
  });

  it("publishes the 23/5 tokenized-stocks article with crawlable metadata, sources, and the X Article link", () => {
    const article = getBlogArticle("us-stocks-23-5-trading-tokenized-stocks-weekend");
    expect(article).not.toBeNull();
    expect(article?.title).toBe(
      "Stocks Go 23/5 on Dec 6. For Tokenized Stocks, the Weekend Is What's Left",
    );
    expect(article?.description).toMatch(/23\/5 US stock trading on 6 Dec 2026/);
    expect(article?.datePublished).toBe("2026-11-30");
    expect(article?.dateModified).toBe("2026-11-30");
    expect(article?.hero.src).toBe("/blog/us-stocks-23-5-trading-tokenized-stocks-weekend/hero.png");
    expect(article?.hero.alt).toMatch(/49-hour weekend close/);
    expect(article?.body).toContain("collect trading fees");
    expect(article?.body).toContain("Fees not guaranteed");
    expect(article?.body).toContain("/blog/us-stocks-23-5-trading-tokenized-stocks-weekend/card_mint_hours.png");
    expect(article?.body).toContain("https://x.com/SoFinancelab/status/2127097323784429999");
    expect(article?.body).toContain("https://www.nasdaq.com/economic-institute/the-print/all-about-how-235-trading-will-work");
    expect(article?.body).toContain("https://www.tokenpost.com/news/investing/54562");
    expect(article?.body).toContain("https://sofinancelab.xyz/pools");
    expect(article?.body).not.toMatch(/\b(earn|yield|apy|apr|backtest|risk-free|auto-rebalance|re-center)\b/i);
    expect(getPublicPngSize(article!.hero.src)).toEqual({ width: 2000, height: 800 });
    expect(getPublicPngSize("/blog/us-stocks-23-5-trading-tokenized-stocks-weekend/card_mint_hours.png")).toEqual({
      width: 1600,
      height: 900,
    });
    const html = renderToStaticMarkup(<BlogMarkdown body={article!.body} />);
    expect(html).toContain("<figure");
    expect(html).toContain("card_mint_hours.png");
    expect(html).toContain('href="https://x.com/SoFinancelab/status/2127097323784429999"');
    expect(html).toContain('href="https://www.nyse.com/publicdocs/nyse/markets/nyse-arca/rule-interpretations/2026/Extended_Hours_Trading_(Arca_Equities)_(11.10.2026).pdf"');
    expect(articles.map((item) => item.slug)).toContain("us-stocks-23-5-trading-tokenized-stocks-weekend");
    const metadata = blogArticleMetadata(article!);
    expect(metadata.alternates).toEqual({
      canonical: "https://sofinancelab.xyz/blog/us-stocks-23-5-trading-tokenized-stocks-weekend",
    });
    expect(metadata.openGraph).toMatchObject({
      type: "article",
      url: "https://sofinancelab.xyz/blog/us-stocks-23-5-trading-tokenized-stocks-weekend",
      images: [
        {
          url: "https://sofinancelab.xyz/blog/us-stocks-23-5-trading-tokenized-stocks-weekend/hero.png",
          alt: article!.hero.alt,
        },
      ],
    });
  });

  it("publishes the live passive market-making article with both charts, a self canonical, and the approved copy rules", () => {
    const slug = "live-passive-market-making-share-denominated-alpha";
    const article = getBlogArticle(slug);
    expect(article).not.toBeNull();
    expect(article?.title).toBe(
      "+17.65% Annualized Share-Denominated Alpha With -0.12% Max Drawdown: 66 Days of Live Passive Market-Making",
    );
    expect(article?.description).toMatch(/66-day live passive market-making test/);
    expect(article?.datePublished).toBe("2026-12-02");
    expect(article?.dateModified).toBe("2026-12-02");
    expect(article?.faq).toEqual([]);
    expect(article?.hero.src).toBe(`/blog/${slug}/share-nav-curves.png`);
    expect(article?.hero.alt).toMatch(/share-denominated cumulative NAV/i);
    expect(article?.hero.alt).toMatch(/buy-and-hold one-share benchmark/);
    expect(article?.body).toContain("Every number below comes from live execution—no simulations, no synthetic fills.");
    expect(article?.body).toContain("Fees not guaranteed");
    expect(article?.body).toContain(`/blog/${slug}/share-nav-curves.png`);
    expect(article?.body).toContain(`/blog/${slug}/alpha-mdd-dashboard.png`);
    expect(article?.body).not.toContain("[Insert Chart");
    const poolCta = `[See this pool's fee estimate →](/pools/spcx-spcxx-raydium-1bps?utm_source=blog&utm_medium=cta&utm_content=${slug})`;
    expect(article?.body).toContain(poolCta);
    expect(article!.body.split(poolCta).length - 1).toBe(2);
    expect(article?.body).not.toMatch(/\bLJ\b/);
    const copy = [article!.title, article!.description, article!.hero.alt, article!.body].join("\n");
    const stripped = copy.replaceAll("Fees not guaranteed", "");
    expect(stripped).not.toMatch(/\b(yield|apy|earn|backtest|guaranteed)\b/i);
    expect(stripped).not.toMatch(/open source/i);
    expect(stripped).not.toMatch(/\b(LP|DEX)\b/);
    expect(stripped).not.toMatch(/out of range|impermanent loss|depeg/i);
    expect(getPublicPngSize(article!.hero.src)).toEqual({ width: 3200, height: 1900 });
    expect(getPublicPngSize(`/blog/${slug}/alpha-mdd-dashboard.png`)).toEqual({ width: 3200, height: 1900 });
    const html = renderToStaticMarkup(<BlogMarkdown body={article!.body} />);
    expect(html).toContain("<figure");
    expect(html).toContain("share-nav-curves.png");
    expect(html).toContain("alpha-mdd-dashboard.png");
    expect(html).toContain("<table");
    expect(html).toContain("capital-weighted");
    expect(publicSitemapPaths()).toContain(`/blog/${slug}`);
    const metadata = blogArticleMetadata(article!);
    expect(metadata.alternates).toEqual({
      canonical: `https://sofinancelab.xyz/blog/${slug}`,
    });
    expect(metadata.openGraph).toMatchObject({
      type: "article",
      url: `https://sofinancelab.xyz/blog/${slug}`,
      images: [
        {
          url: `https://sofinancelab.xyz/blog/${slug}/share-nav-curves.png`,
          alt: article!.hero.alt,
          width: 3200,
          height: 1900,
        },
      ],
    });
    expect(blogArticleJsonLd(article!)).toMatchObject({
      "@graph": [
        {
          "@type": "BlogPosting",
          headline: article!.title,
          author: { "@type": "Organization", name: "SoFinance" },
          publisher: { "@type": "Organization", name: "SoFinance" },
          mainEntityOfPage: { "@id": `https://sofinancelab.xyz/blog/${slug}` },
        },
        { "@type": "BreadcrumbList" },
      ],
    });
  });

  it("publishes the Titan Equities article with a self canonical, sitemap lastmod, and the approved copy rules", async () => {
    const slug = "titan-equities-onchain-pools-vs-sunrise-rfq";
    const article = getBlogArticle(slug);
    expect(article).not.toBeNull();
    expect(article?.title).toBe(
      "Titan Equities Goes Live on Solana: Onchain Pools vs Sunrise RFQ for Tokenized Stocks",
    );
    expect(article?.description).toBe(
      "Titan Equities routes Backpack stock tokens on Solana across onchain pools and Sunrise RFQ. Same-stock pool depth matters for LPs who collect the fees.",
    );
    expect(article!.description.length).toBeLessThan(155);
    expect(article?.datePublished).toBe("2026-12-03");
    expect(article?.dateModified).toBe("2026-12-03");
    expect(article?.faq).toEqual([]);
    expect(article?.hero.src).toBe(`/blog/${slug}/hero.png`);
    expect(article?.hero.alt).toMatch(/Sunrise RFQ/);
    expect(article?.hero.alt).toMatch(/\$1,421,754/);
    expect(article?.body).toContain("When onchain pools beat the RFQ, you get the pools.");
    expect(article?.body).toContain("$ANT, $NVDA, $SPY, $QQQ, $SPCX, and $MU");
    expect(article?.body).toContain("$1.75B");
    expect(article?.body).toContain("$500M");
    expect(article?.body).toContain("$1,421,754");
    expect(article?.body).toContain("$784,060");
    expect(article?.body).toContain("$218,716");
    expect(article?.body).toContain("Raydium $1,252,788 + Meteora $127,768 + Raydium $41,198");
    expect(article?.body).toContain("Raydium $586,535 + Meteora $197,525");
    expect(article?.body).toContain("Meteora $215,628 + Orca $3,052 + Raydium $37");
    expect(article?.body).toContain("2026-12-03T08:18:56Z");
    expect(article?.body).toContain("Fees not guaranteed.");
    expect(article?.body).toContain("Out-of-range positions collect no fees");
    expect(article?.body).toContain("](/pools)");
    expect(article?.body).toContain("self-custodial");
    expect(article?.body).toContain("https://x.com/Titan_Exchange/status/2128308560073494891");
    expect(article?.body).toContain("https://x.com/solana/status/2128320267915063336");
    expect(article?.body).toContain("https://x.com/sunrise/status/2128313525797785692");
    expect(article?.body).toContain("https://www.tokenpost.com/news/business/67454");
    expect(article?.body).toContain("https://defiprime.com/titan-equities-backpack-sunrise-rfq");
    expect(article?.body).not.toMatch(/\bLJ\b/);
    const copy = [article!.title, article!.description, article!.hero.alt, article!.body].join("\n");
    const stripped = copy.replaceAll("Fees not guaranteed", "");
    for (const word of ["yield", "apy", "earn", "backtest", "guaranteed", "open source", "auto-rebalance", "re-center", "passive income", "risk-free", "zero fees"]) {
      expect(stripped.toLowerCase(), word).not.toContain(word);
    }
    expect(copy).not.toMatch(/\bAPR\b/);
    expect(copy).not.toMatch(/\b(LJ|Taiwan|Taipei|Asia)\b/);
    expect(copy).not.toMatch(/UTC\+8/);
    expect(getPublicPngSize(article!.hero.src)).toEqual({ width: 2000, height: 800 });
    expect(publicSitemapPaths()).toContain(`/blog/${slug}`);
    expect(publicSitemapEntries().find((entry) => entry.path === `/blog/${slug}`)).toMatchObject({
      lastModified: "2026-12-03",
      changeFrequency: "monthly",
    });
    const xml = renderSitemapXml(toSitemapUrls(publicSitemapEntries()));
    const block = xml.split("<url>").find((part) => part.includes(`https://sofinancelab.xyz/blog/${slug}</loc>`));
    expect(block).toBeTruthy();
    expect(block!.indexOf("<lastmod>2026-12-03</lastmod>")).toBeGreaterThan(block!.indexOf("</loc>"));
    expect(block!.indexOf("<changefreq>monthly</changefreq>")).toBeGreaterThan(block!.indexOf("<lastmod>"));
    expect(block).not.toContain("xhtml:link");
    const html = renderToStaticMarkup(<BlogMarkdown body={article!.body} />);
    expect(html).toContain("<table");
    expect(html).toContain("$1,421,754");
    expect(html).toContain('href="/pools"');
    expect(html).toContain('href="https://x.com/Titan_Exchange/status/2128308560073494891"');
    expect(html).toContain("When onchain pools beat the RFQ, you get the pools.");
    const index = renderToStaticMarkup(await BlogIndexPage({ params: Promise.resolve({ locale: "en" }) }));
    expect(index).toContain(`href="/blog/${slug}"`);
    expect(index).toContain(article!.title);
    expect(index).toContain(article!.description);
    const metadata = blogArticleMetadata(article!);
    expect(metadata.alternates).toEqual({
      canonical: `https://sofinancelab.xyz/blog/${slug}`,
    });
    expect(metadata.description).toBe(article!.description);
    expect(metadata.openGraph).toMatchObject({
      type: "article",
      url: `https://sofinancelab.xyz/blog/${slug}`,
      images: [
        {
          url: `https://sofinancelab.xyz/blog/${slug}/hero.png`,
          alt: article!.hero.alt,
          width: 2000,
          height: 800,
        },
      ],
    });
    expect(blogArticleJsonLd(article!)).toMatchObject({
      "@graph": [
        {
          "@type": "BlogPosting",
          headline: article!.title,
          datePublished: "2026-12-03",
          dateModified: "2026-12-03",
          author: { "@type": "Organization", name: "SoFinance" },
          publisher: { "@type": "Organization", name: "SoFinance" },
          mainEntityOfPage: { "@id": `https://sofinancelab.xyz/blog/${slug}` },
        },
        { "@type": "BreadcrumbList" },
      ],
    });
  });

  it("publishes the 29 Dec tokenized-stocks record November volume article with a self canonical, sitemap lastmod, and the approved copy", async () => {
    const slug = "tokenized-stocks-record-27-83b-november-2026";
    const article = getBlogArticle(slug);
    expect(article).not.toBeNull();
    expect(articles[0]?.slug).toBe(slug);
    expect(articles[0]?.datePublished).toBe("2026-12-29");
    expect(articles[1]?.slug).toBe("anthropic-ant-record-close-xstocks-frxusd-same-stock-lp");
    expect(article?.title).toBe(
      "Tokenized stocks just had their biggest month. What it means for 2027",
    );
    expect(article?.description).toBe(
      "Tokenized-equity spot volume hit a record $27.83B in November 2026, up 51.0% from October and over 15x January. What CoinGecko's report means for 2027, and where same-stock pools fit.",
    );
    expect(article?.datePublished).toBe("2026-12-29");
    expect(article?.dateModified).toBe("2026-12-29");
    expect(article?.faq).toEqual([]);
    expect(article?.hero.src).toBe(`/blog/${slug}/hero.png`);
    expect(article?.hero.alt).toMatch(/\$27\.83B tokenized-stock spot volume in Nov 2026/);
    expect(article?.hero.alt).toMatch(/\$3\.85B record on 4 Nov/);
    expect(article?.hero.alt).toMatch(/\+51\.0% vs October/);
    expect(article?.cta).toEqual({
      href: "/pools/nvda-nvdax-meteora?amount=100&preset=tight",
      label: "Preview NVDA / NVDAx pool (Meteora DLMM)",
      note: "Single-token deposit, no performance fee, free exit.",
    });
    for (const text of [
      "Tokenized stocks just set a record.",
      "monthly spot volume for tokenized equities hit $27.83B in November",
      "That's up 51.0% from October and over 15x January's level.",
      "Spot volume from 1 Jan to 13 Dec: $115.39B, with 85.8% of it in the second half",
      "January to May averaged $2.19B a month",
      "Market cap: $585.8M on 1 Jan → a record $3.85B on 4 Nov → $3.53B on 13 Dec",
      "Listings grew from 194 to 4,656 across nine issuers",
      "xStocks grew 397.0% to a $997M market cap",
      "The seven issuers that entered since 1 Jan account for 87.4%",
      "Equity perpetuals did $4.23T in volume year to date, against $115.39B in spot.",
      "like Backpack's NVDA and xStocks' NVDAx",
      "NVDA, TSLA, SPCX, MSTR, SPY, QQQ, INTC, AVGO, GOOGL, AMD, AAPL, AMZN, HOOD",
      "[Meteora DLMM pool](/pools/nvda-nvdax-meteora)",
      "$61,826 TVL and $34,574 in 24h volume",
      "Fees not guaranteed.",
      "Hold the stock. Collect the fees.",
      "](/pools/nvda-nvdax-meteora)",
      "[CoinGecko Tokenized Equities Market Report 2026](https://www.coingecko.com/research/publications/tokenized-equities-market-report-2026)",
      "[CoinGecko on X, 27 Dec 2026](https://x.com/coingecko/status/2137064035472277688)",
      "SoFinance pool snapshot, 29 Dec 2026 00:20 UTC",
    ]) {
      expect(article?.body, text).toContain(text);
    }
    expect(article?.body).not.toContain("utm_");
    expect(article?.body).not.toContain("/api/rwa-pairs");
    expect(article?.body).not.toMatch(/^# /);
    const copy = [article!.title, article!.description, article!.hero.alt, article!.body].join("\n");
    const stripped = copy.replaceAll("Fees not guaranteed", "");
    expect(stripped.toLowerCase()).not.toContain("guaranteed");
    expect(stripped.toLowerCase()).not.toMatch(/\bearn(?:s|ed|ing)?\b/);
    expect(englishCopyViolations(stripped)).toEqual([]);
    expect(copy).not.toMatch(/\b(LJ|Taiwan|Taipei|Asia)\b/);
    expect(copy).not.toMatch(/UTC\+8/);
    expect(getPublicPngSize(article!.hero.src)).toEqual({ width: 2000, height: 800 });
    expect(publicSitemapPaths()).toContain(`/blog/${slug}`);
    expect(buildLlmsTxt()).toContain(`[Blog: ${article!.title}](https://sofinancelab.xyz/blog/${slug}): ${article!.description}`);
    expect(publicSitemapEntries().find((entry) => entry.path === `/blog/${slug}`)).toMatchObject({
      lastModified: "2026-12-29",
      changeFrequency: "monthly",
    });
    expect(publicSitemapEntries().find((entry) => entry.path === "/blog")).toMatchObject({
      lastModified: "2026-12-29",
    });
    const xml = renderSitemapXml(toSitemapUrls(publicSitemapEntries()));
    const block = xml.split("<url>").find((part) => part.includes(`https://sofinancelab.xyz/blog/${slug}</loc>`));
    expect(block).toBeTruthy();
    expect(block!.indexOf("<lastmod>2026-12-29</lastmod>")).toBeGreaterThan(block!.indexOf("</loc>"));
    expect(block!.indexOf("<changefreq>monthly</changefreq>")).toBeGreaterThan(block!.indexOf("<lastmod>"));
    expect(block).toContain(`hreflang="zh-Hans" href="https://sofinancelab.xyz/zh-hans/blog/${slug}"`);
    expect(xml).toContain(`<loc>https://sofinancelab.xyz/zh-hans/blog/${slug}</loc>`);
    const html = renderToStaticMarkup(<BlogMarkdown body={article!.body} />);
    expect(html).toContain("<ul");
    expect(html).toContain("<ol");
    expect(html).toContain("Fees not guaranteed.");
    expect(html).toContain('href="/pools/nvda-nvdax-meteora"');
    expect(html).toContain('href="https://www.coingecko.com/research/publications/tokenized-equities-market-report-2026"');
    expect(html).not.toContain("<h1");
    const index = renderToStaticMarkup(await BlogIndexPage({ params: Promise.resolve({ locale: "en" }) }));
    expect(index).toContain(`href="/blog/${slug}"`);
    expect(index).toContain(article!.title);
    expect(index).toContain(article!.description);
    const metadata = blogArticleMetadata(article!);
    expect(metadata.alternates).toEqual({
      canonical: `https://sofinancelab.xyz/blog/${slug}`,
      languages: { en: `/blog/${slug}`, "zh-Hans": `/zh-hans/blog/${slug}`, "x-default": `/blog/${slug}` },
    });
    expect(metadata.description).toBe(article!.description);
    expect(metadata.openGraph).toMatchObject({
      type: "article",
      url: `https://sofinancelab.xyz/blog/${slug}`,
      images: [
        {
          url: `https://sofinancelab.xyz/blog/${slug}/hero.png`,
          alt: article!.hero.alt,
          width: 2000,
          height: 800,
        },
      ],
    });
    expect(blogArticleJsonLd(article!)).toMatchObject({
      "@graph": [
        {
          "@type": "BlogPosting",
          headline: article!.title,
          datePublished: "2026-12-29",
          dateModified: "2026-12-29",
          author: { "@type": "Organization", name: "SoFinance" },
          publisher: { "@type": "Organization", name: "SoFinance" },
          mainEntityOfPage: { "@id": `https://sofinancelab.xyz/blog/${slug}` },
        },
        { "@type": "BreadcrumbList" },
      ],
    });
    expect(renderToStaticMarkup(<BlogArticleView article={article!} />)).toContain('data-testid="blog-article-cta"');
    expect(renderToStaticMarkup(<BlogArticleView article={article!} />)).toContain(
      'href="/pools/nvda-nvdax-meteora?amount=100&amp;preset=tight"',
    );
  });

  it("publishes the 25 Dec Anthropic $ANT record close and xStocks/Frax frxUSD same-stock LP article with a self canonical, sitemap lastmod, and the draft copy", async () => {
    const slug = "anthropic-ant-record-close-xstocks-frxusd-same-stock-lp";
    const article = getBlogArticle(slug);
    expect(article).not.toBeNull();
    expect(articles[0]?.slug).toBe("tokenized-stocks-record-27-83b-november-2026");
    expect(articles[0]?.datePublished).toBe("2026-12-29");
    expect(articles[1]?.slug).toBe(slug);
    expect(article?.title).toBe(
      "Anthropic ($ANT) Hits Record Close $157.05 as xStocks and Frax Expand 24/7 Tokenized-Stock Pools",
    );
    expect(article?.description).toBe(
      "Anthropic ($ANT) closed at a record $157.05 on 24 Dec 2026 while xStocks and Frax launched frxUSD pools on Ethereum. Compare stablecoin-paired vs same-stock Solana LP data for ANTx/ANT.",
    );
    expect(article?.datePublished).toBe("2026-12-25");
    expect(article?.dateModified).toBe("2026-12-25");
    expect(article?.faq).toEqual([]);
    expect(article?.hero.src).toBe(`/blog/${slug}/card.png`);
    expect(article?.hero.alt).toMatch(/\$ANT hits record close/);
    expect(article?.hero.alt).toContain("Fees not guaranteed");
    for (const text of [
      "On **24 December 2026**, **Anthropic ($ANT)** closed at a record **$157.05**",
      "## Key Market Move (Verified 24–25 Dec 2026 UTC)",
      "## New Stablecoin-Paired Pools on Ethereum: xStocks × Frax",
      "## Live Solana `ANTx/ANT` Pool Data (25 Dec 2026 UTC)",
      "`4ucRRukotNEH4egVhR3xyQ7biLs5YWzNuCJwbas2TCpr`",
      "### All 7-Day Range Presets (via `pool_get_range_apr`)",
      "## Inspect Live Pools via Browser or Public MCP",
      "https://sofinancelab.xyz/pools",
      "https://sofinancelab.xyz/app/ai",
      "Fees not guaranteed, and tokenized stocks carry issuer",
    ]) {
      expect(article?.body, text).toContain(text);
    }
    expect(article?.body).not.toContain("sofinance-gtm");
    expect(article?.body).not.toMatch(/^# /);
    const copy = [article!.title, article!.description, article!.hero.alt, article!.body].join("\n");
    const stripped = copy.replaceAll("Fees not guaranteed", "");
    expect(stripped.toLowerCase()).not.toContain("guaranteed");
    expect(englishCopyViolations(stripped)).toEqual([]);
    expect(copy).not.toMatch(/\b(LJ|Taiwan|Taipei|Asia)\b/);
    expect(copy).not.toMatch(/UTC\+8/);
    expect(getPublicPngSize(article!.hero.src)).toEqual({ width: 1600, height: 900 });
    expect(publicSitemapPaths()).toContain(`/blog/${slug}`);
    expect(buildLlmsTxt()).toContain(`[Blog: ${article!.title}](https://sofinancelab.xyz/blog/${slug}): ${article!.description}`);
    expect(publicSitemapEntries().find((entry) => entry.path === `/blog/${slug}`)).toMatchObject({
      lastModified: "2026-12-25",
      changeFrequency: "monthly",
    });
    expect(publicSitemapEntries().find((entry) => entry.path === "/blog")).toMatchObject({
      lastModified: "2026-12-29",
    });
    const xml = renderSitemapXml(toSitemapUrls(publicSitemapEntries()));
    const block = xml.split("<url>").find((part) => part.includes(`https://sofinancelab.xyz/blog/${slug}</loc>`));
    expect(block).toBeTruthy();
    expect(block!.indexOf("<lastmod>2026-12-25</lastmod>")).toBeGreaterThan(block!.indexOf("</loc>"));
    expect(block!.indexOf("<changefreq>monthly</changefreq>")).toBeGreaterThan(block!.indexOf("<lastmod>"));
    expect(block).toContain(`hreflang="zh-Hans" href="https://sofinancelab.xyz/zh-hans/blog/${slug}"`);
    expect(xml).toContain(`<loc>https://sofinancelab.xyz/zh-hans/blog/${slug}</loc>`);
    const html = renderToStaticMarkup(<BlogMarkdown body={article!.body} />);
    expect(html).toContain("Fees not guaranteed");
    expect(html).toContain('href="/pools"');
    expect(html).not.toContain("<h1");
    const index = renderToStaticMarkup(await BlogIndexPage({ params: Promise.resolve({ locale: "en" }) }));
    expect(index).toContain(`href="/blog/${slug}"`);
    expect(index).toContain(article!.title);
    expect(index).toContain(article!.description);
    const metadata = blogArticleMetadata(article!);
    expect(metadata.alternates).toEqual({
      canonical: `https://sofinancelab.xyz/blog/${slug}`,
      languages: { en: `/blog/${slug}`, "zh-Hans": `/zh-hans/blog/${slug}`, "x-default": `/blog/${slug}` },
    });
    expect(metadata.description).toBe(article!.description);
    expect(metadata.openGraph).toMatchObject({
      type: "article",
      url: `https://sofinancelab.xyz/blog/${slug}`,
      images: [
        {
          url: `https://sofinancelab.xyz/blog/${slug}/card.png`,
          alt: article!.hero.alt,
          width: 1600,
          height: 900,
        },
      ],
    });
    expect(blogArticleJsonLd(article!)).toMatchObject({
      "@graph": [
        {
          "@type": "BlogPosting",
          headline: article!.title,
          datePublished: "2026-12-25",
          dateModified: "2026-12-25",
          author: { "@type": "Organization", name: "SoFinance" },
          publisher: { "@type": "Organization", name: "SoFinance" },
          mainEntityOfPage: { "@id": `https://sofinancelab.xyz/blog/${slug}` },
        },
        { "@type": "BreadcrumbList" },
      ],
    });
  });

  it("publishes the 23 Dec SpaceX Starship double catch and $SPCX/$SPCXx Solana pool article with a self canonical, sitemap lastmod, and the draft copy", async () => {
    const slug = "spacex-starship-double-catch-spcx-spcxx-pool";
    const article = getBlogArticle(slug);
    expect(article).not.toBeNull();
    expect(articles[0]?.slug).toBe("tokenized-stocks-record-27-83b-november-2026");
    expect(articles[0]?.datePublished).toBe("2026-12-29");
    expect(articles[1]?.slug).toBe("anthropic-ant-record-close-xstocks-frxusd-same-stock-lp");
    expect(articles[2]?.slug).toBe("spacex-starship-double-catch-spcx-spcxx-pool");
    expect(articles[3]?.slug).toBe("strategy-855k-btc-mstr-mstrx-solana-pool");
    expect(articles[4]?.slug).toBe("solana-tokenized-stocks-235m-holders-raydium-10b");
    expect(articles[5]?.slug).toBe("anthropic-2t-nasdaq-100-entry-antx-solana-pools");
    expect(articles[6]?.slug).toBe("building-sofinance-same-stock-lp-and-ai-agent-on-solana");
    expect(articles[7]?.slug).toBe("micron-fq1-semi-rally-nvdax-solana-pools");
    expect(article?.title).toBe(
      "SpaceX Completes First Starship Double Catch — Inside the $SPCX/$SPCXx Solana Pool",
    );
    expect(article?.description).toBe(
      "SpaceX caught both Super Heavy and Ship 43 during Starship Flight 16 on 22 Dec 2026. Here is how $SPCX moved and how Solana's $SPCX/$SPCXx Raydium CLMM pool handled $1.41M in 7-day volume.",
    );
    expect(article?.datePublished).toBe("2026-12-23");
    expect(article?.dateModified).toBe("2026-12-23");
    expect(article?.faq).toEqual([]);
    expect(article?.hero.src).toBe(`/blog/${slug}/card.png`);
    expect(article?.hero.alt).toMatch(/First Full Starship Double Catch/);
    expect(article?.hero.alt).toMatch(/\$SPCX \/ \$SPCXx, Backpack \/ xStocks/);
    expect(article?.hero.alt).toContain("Steve Jurvetson CC BY 2.0");
    for (const text of [
      "On **22 December 2026 at 19:44 UTC**, SpaceX completed the first full double catch",
      "## How $SPCX Moved",
      "**$152.50**",
      "## How Solana's $SPCX / $SPCXx Same-Stock Pool Traded",
      "| 7d Volume | **$1,407,058** |",
      "## Same-Stock Ranges Picked From 7 Days of Fee Data",
      "*Fees not guaranteed. Trading fees depend on future volume",
      "## Key Takeaway",
      "https://sofinancelab.xyz/pools",
      "Card photo: Steve Jurvetson, CC BY 2.0 via Wikimedia Commons (Flight 5 tower catch).",
    ]) {
      expect(article?.body, text).toContain(text);
    }
    expect(article?.body).not.toContain("sofinance-gtm");
    expect(article?.body).not.toContain("ctaPoolSlug");
    expect(article?.body).not.toMatch(/^# /);
    const copy = [article!.title, article!.description, article!.hero.alt, article!.body].join("\n");
    const stripped = copy.replaceAll("Fees not guaranteed", "");
    expect(stripped.toLowerCase()).not.toContain("guaranteed");
    expect(englishCopyViolations(stripped)).toEqual([]);
    expect(copy).not.toMatch(/\b(LJ|Taiwan|Taipei|Asia)\b/);
    expect(copy).not.toMatch(/UTC\+8/);
    expect(getPublicPngSize(article!.hero.src)).toEqual({ width: 1600, height: 900 });
    expect(publicSitemapPaths()).toContain(`/blog/${slug}`);
    expect(buildLlmsTxt()).toContain(`[Blog: ${article!.title}](https://sofinancelab.xyz/blog/${slug}): ${article!.description}`);
    expect(publicSitemapEntries().find((entry) => entry.path === `/blog/${slug}`)).toMatchObject({
      lastModified: "2026-12-23",
      changeFrequency: "monthly",
    });
    expect(publicSitemapEntries().find((entry) => entry.path === "/blog")).toMatchObject({
      lastModified: "2026-12-29",
    });
    const xml = renderSitemapXml(toSitemapUrls(publicSitemapEntries()));
    const block = xml.split("<url>").find((part) => part.includes(`https://sofinancelab.xyz/blog/${slug}</loc>`));
    expect(block).toBeTruthy();
    expect(block!.indexOf("<lastmod>2026-12-23</lastmod>")).toBeGreaterThan(block!.indexOf("</loc>"));
    expect(block!.indexOf("<changefreq>monthly</changefreq>")).toBeGreaterThan(block!.indexOf("<lastmod>"));
    expect(block).not.toContain("xhtml:link");
    const html = renderToStaticMarkup(<BlogMarkdown body={article!.body} />);
    expect(html).toContain("Fees not guaranteed.");
    expect(html).toContain("Steve Jurvetson, CC BY 2.0 via Wikimedia Commons (Flight 5 tower catch)");
    expect(html).toContain('href="/pools"');
    expect(html).not.toContain("<h1");
    const index = renderToStaticMarkup(await BlogIndexPage({ params: Promise.resolve({ locale: "en" }) }));
    expect(index).toContain(`href="/blog/${slug}"`);
    expect(index).toContain(article!.title);
    expect(index).toContain(article!.description);
    const metadata = blogArticleMetadata(article!);
    expect(metadata.alternates).toEqual({
      canonical: `https://sofinancelab.xyz/blog/${slug}`,
    });
    expect(metadata.description).toBe(article!.description);
    expect(metadata.openGraph).toMatchObject({
      type: "article",
      url: `https://sofinancelab.xyz/blog/${slug}`,
      images: [
        {
          url: `https://sofinancelab.xyz/blog/${slug}/card.png`,
          alt: article!.hero.alt,
          width: 1600,
          height: 900,
        },
      ],
    });
    expect(blogArticleJsonLd(article!)).toMatchObject({
      "@graph": [
        {
          "@type": "BlogPosting",
          headline: article!.title,
          datePublished: "2026-12-23",
          dateModified: "2026-12-23",
          author: { "@type": "Organization", name: "SoFinance" },
          publisher: { "@type": "Organization", name: "SoFinance" },
          mainEntityOfPage: { "@id": `https://sofinancelab.xyz/blog/${slug}` },
        },
        { "@type": "BreadcrumbList" },
      ],
    });
  });

  it("publishes the 22 Dec Strategy 1,500 BTC and $MSTR/$MSTRx Solana pool article with a self canonical, sitemap lastmod, and the draft copy", async () => {
    const slug = "strategy-855k-btc-mstr-mstrx-solana-pool";
    const article = getBlogArticle(slug);
    expect(article).not.toBeNull();
    expect(articles[0]?.slug).toBe("tokenized-stocks-record-27-83b-november-2026");
    expect(articles[0]?.datePublished).toBe("2026-12-29");
    expect(articles[1]?.slug).toBe("anthropic-ant-record-close-xstocks-frxusd-same-stock-lp");
    expect(articles[2]?.slug).toBe("spacex-starship-double-catch-spcx-spcxx-pool");
    expect(articles[3]?.slug).toBe("strategy-855k-btc-mstr-mstrx-solana-pool");
    expect(articles[4]?.slug).toBe("solana-tokenized-stocks-235m-holders-raydium-10b");
    expect(articles[5]?.slug).toBe("anthropic-2t-nasdaq-100-entry-antx-solana-pools");
    expect(articles[6]?.slug).toBe("building-sofinance-same-stock-lp-and-ai-agent-on-solana");
    expect(articles[7]?.slug).toBe("micron-fq1-semi-rally-nvdax-solana-pools");
    expect(article?.title).toBe(
      "Strategy Triples Weekly Bitcoin Buy to 1,500 BTC — How the $MSTR/$MSTRx Solana Pool Reacted",
    );
    expect(article?.description).toBe(
      "Strategy's 21 Dec 2026 Form 8-K confirmed 1,500 BTC bought (855,000 BTC total, no sale) and $328.3M of STRC buybacks. Here is how Solana's $MSTR/$MSTRx Raydium CLMM pool handled $943.1K in 7-day volume.",
    );
    expect(article?.datePublished).toBe("2026-12-22");
    expect(article?.dateModified).toBe("2026-12-22");
    expect(article?.faq).toEqual([]);
    expect(article?.hero.src).toBe(`/blog/${slug}/card.png`);
    expect(article?.hero.alt).toMatch(/Strategy triples weekly \$BTC buy/);
    expect(article?.hero.alt).toMatch(/\$MSTR \/ \$MSTRx, Raydium CLMM, 0\.05% tier/);
    for (const text of [
      "On **21 December 2026 at 13:00 UTC**, Strategy Inc.",
      "## Key Numbers from the 21 Dec 2026 Form 8-K",
      "**855,000 BTC**",
      "## How Solana's Same-Stock `$MSTR / $MSTRx` Pool Traded",
      "| 7d Volume | **$943,127** | **10.1x** weekly TVL turnover |",
      "### Historical Range Analysis (7-Day Window)",
      "**Fees not guaranteed.**",
      "## Why Same-Stock LPs Care",
      "https://sofinancelab.xyz/pools?utm_source=blog&utm_medium=internal&utm_campaign=20261222-mstr-855k",
      "## Sources",
      "*Card portrait: Michael Saylor by ReasonTV via Wikimedia Commons (CC BY 3.0).*",
    ]) {
      expect(article?.body, text).toContain(text);
    }
    expect(article?.body).not.toContain("sofinance-gtm");
    expect(article?.body).not.toContain("ctaPoolSlug");
    expect(article?.body).not.toMatch(/^# /);
    const copy = [article!.title, article!.description, article!.hero.alt, article!.body].join("\n");
    const stripped = copy.replaceAll("Fees not guaranteed", "");
    expect(stripped.toLowerCase()).not.toContain("guaranteed");
    expect(englishCopyViolations(stripped)).toEqual([]);
    expect(copy).not.toMatch(/\b(LJ|Taiwan|Taipei|Asia)\b/);
    expect(copy).not.toMatch(/UTC\+8/);
    expect(getPublicPngSize(article!.hero.src)).toEqual({ width: 1600, height: 900 });
    expect(publicSitemapPaths()).toContain(`/blog/${slug}`);
    expect(buildLlmsTxt()).toContain(`[Blog: ${article!.title}](https://sofinancelab.xyz/blog/${slug}): ${article!.description}`);
    expect(publicSitemapEntries().find((entry) => entry.path === `/blog/${slug}`)).toMatchObject({
      lastModified: "2026-12-22",
      changeFrequency: "monthly",
    });
    expect(publicSitemapEntries().find((entry) => entry.path === "/blog")).toMatchObject({
      lastModified: "2026-12-29",
    });
    const xml = renderSitemapXml(toSitemapUrls(publicSitemapEntries()));
    const block = xml.split("<url>").find((part) => part.includes(`https://sofinancelab.xyz/blog/${slug}</loc>`));
    expect(block).toBeTruthy();
    expect(block!.indexOf("<lastmod>2026-12-22</lastmod>")).toBeGreaterThan(block!.indexOf("</loc>"));
    expect(block!.indexOf("<changefreq>monthly</changefreq>")).toBeGreaterThan(block!.indexOf("<lastmod>"));
    expect(block).not.toContain("xhtml:link");
    const html = renderToStaticMarkup(<BlogMarkdown body={article!.body} />);
    expect(html).toContain("Fees not guaranteed.");
    expect(html).toContain("do not guarantee future results.");
    expect(html).toContain('href="/pools?utm_source=blog&amp;utm_medium=internal&amp;utm_campaign=20261222-mstr-855k"');
    expect(html).not.toContain("<h1");
    const index = renderToStaticMarkup(await BlogIndexPage({ params: Promise.resolve({ locale: "en" }) }));
    expect(index).toContain(`href="/blog/${slug}"`);
    expect(index).toContain(article!.title);
    expect(index).toContain(article!.description);
    const metadata = blogArticleMetadata(article!);
    expect(metadata.alternates).toEqual({
      canonical: `https://sofinancelab.xyz/blog/${slug}`,
    });
    expect(metadata.description).toBe(article!.description);
    expect(metadata.openGraph).toMatchObject({
      type: "article",
      url: `https://sofinancelab.xyz/blog/${slug}`,
      images: [
        {
          url: `https://sofinancelab.xyz/blog/${slug}/card.png`,
          alt: article!.hero.alt,
          width: 1600,
          height: 900,
        },
      ],
    });
    expect(blogArticleJsonLd(article!)).toMatchObject({
      "@graph": [
        {
          "@type": "BlogPosting",
          headline: article!.title,
          datePublished: "2026-12-22",
          dateModified: "2026-12-22",
          author: { "@type": "Organization", name: "SoFinance" },
          publisher: { "@type": "Organization", name: "SoFinance" },
          mainEntityOfPage: { "@id": `https://sofinancelab.xyz/blog/${slug}` },
        },
        { "@type": "BreadcrumbList" },
      ],
    });
  });

  it("publishes the 21 Dec Solana 2.35M tokenized-stock holders and Raydium $10B article with a self canonical, sitemap lastmod, and the draft copy", async () => {
    const slug = "solana-tokenized-stocks-235m-holders-raydium-10b";
    const article = getBlogArticle(slug);
    expect(article).not.toBeNull();
    expect(articles[0]?.slug).toBe("tokenized-stocks-record-27-83b-november-2026");
    expect(articles[0]?.datePublished).toBe("2026-12-29");
    expect(articles[1]?.slug).toBe("anthropic-ant-record-close-xstocks-frxusd-same-stock-lp");
    expect(articles[2]?.slug).toBe("spacex-starship-double-catch-spcx-spcxx-pool");
    expect(articles[3]?.slug).toBe("strategy-855k-btc-mstr-mstrx-solana-pool");
    expect(articles[4]?.slug).toBe(slug);
    expect(articles[5]?.slug).toBe("anthropic-2t-nasdaq-100-entry-antx-solana-pools");
    expect(articles[6]?.slug).toBe("building-sofinance-same-stock-lp-and-ai-agent-on-solana");
    expect(articles[7]?.slug).toBe("micron-fq1-semi-rally-nvdax-solana-pools");
    expect(article?.title).toBe(
      "Solana Hits 2.35M Tokenized-Stock Holders and Raydium Tops $10B: What It Means for Same-Stock LPs",
    );
    expect(article?.description).toBe(
      "Solana reached 2.35M tokenized-stock holder addresses (23x YTD) as Raydium crossed $10B in cumulative tokenized equity volume. Live same-stock pool turnover on Meteora and Raydium.",
    );
    expect(article?.datePublished).toBe("2026-12-21");
    expect(article?.dateModified).toBe("2026-12-21");
    expect(article?.faq).toEqual([]);
    expect(article?.hero.src).toBe(`/blog/${slug}/card.png`);
    expect(article?.hero.alt).toMatch(/2\.35M Holders\. \$10B Volume/);
    expect(article?.hero.alt).toMatch(/\$ANTx \/ \$ANT Raydium CLMM 1 bp/);
    for (const text of [
      "Solana's tokenized equity market crossed two major milestones",
      "> **Looking at live same-stock pools?**",
      "## Why Off-Hours Flow Is Driving On-Chain Turnover",
      "roughly **60% of its $10B tokenized-stock volume occurred outside regular U.S. equity trading hours**",
      "## Live Solana Same-Stock Pool Snapshot (21 Dec 12:04 UTC)",
      "| `$NVDA / $NVDAx` | Meteora DLMM | 1 bp | $51,845 | $115,615 | **2.23x** |",
      "| `$SPCX / $SPCXx` | Raydium CLMM | 1 bp | $305,949 | $113,478 | **0.37x** |",
      "| `$MSTR / $MSTRx` | Raydium CLMM | 5 bp | $88,255 | $92,080 | **1.04x** |",
      "| `$ANTx / $ANT` | Raydium CLMM | 1 bp | $28,158 | $47,810 | **1.70x** |",
      "## How Holders Use SoFinance",
      "[sofinancelab.xyz/pools](/pools)",
      "Trading fees vary with market activity. Fees not guaranteed.",
    ]) {
      expect(article?.body, text).toContain(text);
    }
    expect(article?.body).not.toContain("sofinance-gtm");
    expect(article?.body).not.toContain("ctaPoolSlug");
    expect(article?.body).not.toMatch(/^# /);
    const copy = [article!.title, article!.description, article!.hero.alt, article!.body].join("\n");
    const stripped = copy.replaceAll("Fees not guaranteed", "");
    expect(stripped.toLowerCase()).not.toContain("guaranteed");
    expect(englishCopyViolations(stripped)).toEqual([]);
    expect(copy).not.toMatch(/\b(LJ|Taiwan|Taipei|Asia)\b/);
    expect(copy).not.toMatch(/UTC\+8/);
    expect(getPublicPngSize(article!.hero.src)).toEqual({ width: 1600, height: 900 });
    expect(publicSitemapPaths()).toContain(`/blog/${slug}`);
    expect(buildLlmsTxt()).toContain(`[Blog: ${article!.title}](https://sofinancelab.xyz/blog/${slug}): ${article!.description}`);
    expect(publicSitemapEntries().find((entry) => entry.path === `/blog/${slug}`)).toMatchObject({
      lastModified: "2026-12-21",
      changeFrequency: "monthly",
    });
    expect(publicSitemapEntries().find((entry) => entry.path === "/blog")).toMatchObject({
      lastModified: "2026-12-29",
    });
    const xml = renderSitemapXml(toSitemapUrls(publicSitemapEntries()));
    const block = xml.split("<url>").find((part) => part.includes(`https://sofinancelab.xyz/blog/${slug}</loc>`));
    expect(block).toBeTruthy();
    expect(block!.indexOf("<lastmod>2026-12-21</lastmod>")).toBeGreaterThan(block!.indexOf("</loc>"));
    expect(block!.indexOf("<changefreq>monthly</changefreq>")).toBeGreaterThan(block!.indexOf("<lastmod>"));
    expect(block).toContain(`hreflang="zh-Hans" href="https://sofinancelab.xyz/zh-hans/blog/${slug}"`);
    expect(xml).toContain(`<loc>https://sofinancelab.xyz/zh-hans/blog/${slug}</loc>`);
    const html = renderToStaticMarkup(<BlogMarkdown body={article!.body} />);
    expect(html).toContain("Fees not guaranteed.");
    expect(html).toContain('href="/pools"');
    expect(html).not.toContain("<h1");
    const index = renderToStaticMarkup(await BlogIndexPage({ params: Promise.resolve({ locale: "en" }) }));
    expect(index).toContain(`href="/blog/${slug}"`);
    expect(index).toContain(article!.title);
    expect(index).toContain(article!.description);
    const metadata = blogArticleMetadata(article!);
    expect(metadata.alternates).toEqual({
      canonical: `https://sofinancelab.xyz/blog/${slug}`,
      languages: { en: `/blog/${slug}`, "zh-Hans": `/zh-hans/blog/${slug}`, "x-default": `/blog/${slug}` },
    });
    expect(metadata.description).toBe(article!.description);
    expect(metadata.openGraph).toMatchObject({
      type: "article",
      url: `https://sofinancelab.xyz/blog/${slug}`,
      images: [
        {
          url: `https://sofinancelab.xyz/blog/${slug}/card.png`,
          alt: article!.hero.alt,
          width: 1600,
          height: 900,
        },
      ],
    });
    expect(blogArticleJsonLd(article!)).toMatchObject({
      "@graph": [
        {
          "@type": "BlogPosting",
          headline: article!.title,
          datePublished: "2026-12-21",
          dateModified: "2026-12-21",
          author: { "@type": "Organization", name: "SoFinance" },
          publisher: { "@type": "Organization", name: "SoFinance" },
          mainEntityOfPage: { "@id": `https://sofinancelab.xyz/blog/${slug}` },
        },
        { "@type": "BreadcrumbList" },
      ],
    });
  });

  it("publishes the CoinGecko Long Tail Bonus Bounty Building SoFinance from zero article with a self canonical, sitemap lastmod, and the approved copy", async () => {
    const slug = "building-sofinance-same-stock-lp-and-ai-agent-on-solana";
    const article = getBlogArticle(slug);
    expect(article).not.toBeNull();
    expect(articles[0]?.slug).toBe("tokenized-stocks-record-27-83b-november-2026");
    expect(articles[0]?.datePublished).toBe("2026-12-29");
    expect(articles[1]?.slug).toBe("anthropic-ant-record-close-xstocks-frxusd-same-stock-lp");
    expect(articles[2]?.slug).toBe("spacex-starship-double-catch-spcx-spcxx-pool");
    expect(articles[3]?.slug).toBe("strategy-855k-btc-mstr-mstrx-solana-pool");
    expect(articles[4]?.slug).toBe("solana-tokenized-stocks-235m-holders-raydium-10b");
    expect(articles[5]?.slug).toBe("anthropic-2t-nasdaq-100-entry-antx-solana-pools");
    expect(articles[6]?.slug).toBe(slug);
    expect(articles[6]?.datePublished).toBe("2026-12-19");
    expect(articles[7]?.slug).toBe("micron-fq1-semi-rally-nvdax-solana-pools");
    expect(article?.title).toBe(
      "Building SoFinance from zero: same-stock liquidity pools, on-chain data from GeckoTerminal, and an AI agent that never holds your keys",
    );
    expect(article?.description).toBe(
      "How the SoFinance team went from a Raydium-only tool for same-stock tokenized stock pools to a multi-DEX, multi-chain app, and then to an MCP server that lets AI agents prepare LP transactions for the user's own wallet. What we chose, what broke, and what we would do again.",
    );
    expect(article?.datePublished).toBe("2026-12-19");
    expect(article?.dateModified).toBe("2026-12-19");
    expect(article?.faq).toEqual([]);
    expect(article?.hero.src).toBe(`/blog/${slug}/card.png`);
    expect(article?.hero.alt).toBe(
      "Building SoFinance from zero: same-stock LP across Solana DEXes, GeckoTerminal on-chain data, and non-custodial AI agent MCP",
    );
    for (const text of [
      "### Why we built it",
      "Holders who want their tokens to work for them usually face two options",
      "### Starting point: Raydium CLMM, Next.js, and one shared engine",
      "### Growing past one DEX",
      "### Not reinventing on-chain analytics: GeckoTerminal and the CoinGecko API",
      "### Extending it to AI agents",
      "[sofinance-coingecko-mcp](https://github.com/sofinancelab/sofinance-coingecko-mcp)",
      "### Keeping keys in the user's wallet",
      'Estimated fee APR is shown as "Est. fee APR X% (based on past data; Fees not guaranteed)"',
      "### What we would tell other builders",
      "7. **Keep signing with the user.**",
      "### Try it",
      "- Pools: https://sofinancelab.xyz/pools",
    ]) {
      expect(article?.body, text).toContain(text);
    }
    expect(article?.body).not.toContain("earn something");
    expect(article?.body).not.toContain("**Title:**");
    expect(article?.body).not.toContain("By the SoFinance team");
    expect(article?.body).not.toContain("sofinance-gtm");
    expect(article?.body).not.toMatch(/^# /);
    const copy = [article!.title, article!.description, article!.hero.alt, article!.body].join("\n");
    const stripped = copy.replaceAll("Fees not guaranteed", "");
    expect(stripped.toLowerCase()).not.toContain("guaranteed");
    expect(englishCopyViolations(stripped)).toEqual([]);
    expect(copy).not.toMatch(/\b(LJ|Taiwan|Taipei|Asia)\b/);
    expect(copy).not.toMatch(/UTC\+8/);
    expect(getPublicPngSize(article!.hero.src)).toEqual({ width: 1600, height: 900 });
    expect(publicSitemapPaths()).toContain(`/blog/${slug}`);
    expect(buildLlmsTxt()).toContain(`[Blog: ${article!.title}](https://sofinancelab.xyz/blog/${slug}): ${article!.description}`);
    expect(publicSitemapEntries().find((entry) => entry.path === `/blog/${slug}`)).toMatchObject({
      lastModified: "2026-12-19",
      changeFrequency: "monthly",
    });
    expect(publicSitemapEntries().find((entry) => entry.path === "/blog")).toMatchObject({
      lastModified: "2026-12-29",
    });
    const xml = renderSitemapXml(toSitemapUrls(publicSitemapEntries()));
    const block = xml.split("<url>").find((part) => part.includes(`https://sofinancelab.xyz/blog/${slug}</loc>`));
    expect(block).toBeTruthy();
    expect(block!.indexOf("<lastmod>2026-12-19</lastmod>")).toBeGreaterThan(block!.indexOf("</loc>"));
    expect(block!.indexOf("<changefreq>monthly</changefreq>")).toBeGreaterThan(block!.indexOf("<lastmod>"));
    expect(block).not.toContain("xhtml:link");
    const html = renderToStaticMarkup(<BlogMarkdown body={article!.body} />);
    expect(html).toContain("Fees not guaranteed)");
    expect(html).toContain('href="https://github.com/sofinancelab/sofinance-coingecko-mcp"');
    const index = renderToStaticMarkup(await BlogIndexPage({ params: Promise.resolve({ locale: "en" }) }));
    expect(index).toContain(`href="/blog/${slug}"`);
    expect(index).toContain(article!.title);
    expect(index).toContain(article!.description);
    const metadata = blogArticleMetadata(article!);
    expect(metadata.alternates).toEqual({
      canonical: `https://sofinancelab.xyz/blog/${slug}`,
    });
    expect(metadata.description).toBe(article!.description);
    expect(metadata.openGraph).toMatchObject({
      type: "article",
      url: `https://sofinancelab.xyz/blog/${slug}`,
      images: [
        {
          url: `https://sofinancelab.xyz/blog/${slug}/card.png`,
          alt: article!.hero.alt,
          width: 1600,
          height: 900,
        },
      ],
    });
    expect(blogArticleJsonLd(article!)).toMatchObject({
      "@graph": [
        {
          "@type": "BlogPosting",
          headline: article!.title,
          datePublished: "2026-12-19",
          dateModified: "2026-12-19",
          author: { "@type": "Organization", name: "SoFinance" },
          publisher: { "@type": "Organization", name: "SoFinance" },
          mainEntityOfPage: { "@id": `https://sofinancelab.xyz/blog/${slug}` },
        },
        { "@type": "BreadcrumbList" },
      ],
    });
  });

  it("publishes the Anthropic $2.12T Nasdaq-100 entry ANTx article with a self canonical, sitemap lastmod, and the draft copy", async () => {
    const slug = "anthropic-2t-nasdaq-100-entry-antx-solana-pools";
    const article = getBlogArticle(slug);
    expect(article).not.toBeNull();
    expect(articles[5]?.slug).toBe(slug);
    expect(articles[5]?.datePublished).toBe("2026-12-19");
    expect(articles[6]?.slug).toBe("building-sofinance-same-stock-lp-and-ai-agent-on-solana");
    expect(articles[7]?.slug).toBe("micron-fq1-semi-rally-nvdax-solana-pools");
    expect(article?.title).toBe(
      "Anthropic ($ANT) Crosses $2.12T Ahead of Nasdaq-100 Entry: What Same-Stock $ANT/$ANTx Pools Show on Solana",
    );
    expect(article?.description).toBe(
      "Anthropic ($ANT) surged +12.78% to $155.07 on 18 Dec 2026 ahead of its Nasdaq-100 ($QQQ) inclusion. Live data on Solana's $ANT/$ANTx same-stock pools on Raydium and Meteora.",
    );
    expect(article?.datePublished).toBe("2026-12-19");
    expect(article?.dateModified).toBe("2026-12-19");
    expect(article?.faq).toEqual([]);
    expect(article?.hero.src).toBe(`/blog/${slug}/card.png`);
    expect(article?.hero.alt).toMatch(/\$ANT crosses \$2\.12T/);
    expect(article?.hero.alt).toMatch(/\$135\.0K 24h volume/);
    for (const text of [
      "On Friday, 18 December 2026 (21:00 UTC close), **Anthropic ($ANT)** climbed **+12.78%**",
      "## Why $ANT Rallied Into Friday's Close",
      "mechanical index-fund buying tied to the inclusion could exceed **$18 billion**",
      "## What Happened Onchain in Solana's Same-Stock $ANT / $ANTx Pools",
      "| **ANTx / ANT** | Raydium CLMM | $101.3K | $27.9K | 3.6x | 15.3% (micro) / 14.5% (tight) |",
      "| **ANT / ANTx** | Meteora DLMM | $33.7K | $19.5K | 1.7x | 20.3% (micro) / 15.4% (tight) |",
      "| **Combined** | **Solana DEXs** | **$135.0K** | **$47.5K** | **2.8x** | — |",
      "*Ranges picked from 7 days of fee data. Fees not guaranteed. Not a prediction.*",
      "## Why Index Rebalances Matter for Same-Stock LPs",
      "[SoFinance](/pools)",
      "not a prediction. Fees not guaranteed.*",
    ]) {
      expect(article?.body, text).toContain(text);
    }
    expect(article?.body).not.toContain("sofinance-gtm");
    expect(article?.body).not.toMatch(/^# /);
    const copy = [article!.title, article!.description, article!.hero.alt, article!.body].join("\n");
    const stripped = copy.replaceAll("Fees not guaranteed", "");
    expect(stripped.toLowerCase()).not.toContain("guaranteed");
    expect(englishCopyViolations(stripped)).toEqual([]);
    expect(copy).not.toMatch(/\b(LJ|Taiwan|Taipei|Asia)\b/);
    expect(copy).not.toMatch(/UTC\+8/);
    expect(getPublicPngSize(article!.hero.src)).toEqual({ width: 1600, height: 900 });
    expect(publicSitemapPaths()).toContain(`/blog/${slug}`);
    expect(buildLlmsTxt()).toContain(`[Blog: ${article!.title}](https://sofinancelab.xyz/blog/${slug}): ${article!.description}`);
    expect(publicSitemapEntries().find((entry) => entry.path === `/blog/${slug}`)).toMatchObject({
      lastModified: "2026-12-19",
      changeFrequency: "monthly",
    });
    expect(publicSitemapEntries().find((entry) => entry.path === "/blog")).toMatchObject({
      lastModified: "2026-12-29",
    });
    const xml = renderSitemapXml(toSitemapUrls(publicSitemapEntries()));
    const block = xml.split("<url>").find((part) => part.includes(`https://sofinancelab.xyz/blog/${slug}</loc>`));
    expect(block).toBeTruthy();
    expect(block!.indexOf("<lastmod>2026-12-19</lastmod>")).toBeGreaterThan(block!.indexOf("</loc>"));
    expect(block!.indexOf("<changefreq>monthly</changefreq>")).toBeGreaterThan(block!.indexOf("<lastmod>"));
    expect(block).not.toContain("xhtml:link");
    const html = renderToStaticMarkup(<BlogMarkdown body={article!.body} />);
    expect(html).toContain("Fees not guaranteed.");
    expect(html).toContain('href="/pools"');
    const index = renderToStaticMarkup(await BlogIndexPage({ params: Promise.resolve({ locale: "en" }) }));
    expect(index).toContain(`href="/blog/${slug}"`);
    expect(index).toContain(article!.title);
    expect(index).toContain(article!.description);
    const metadata = blogArticleMetadata(article!);
    expect(metadata.alternates).toEqual({
      canonical: `https://sofinancelab.xyz/blog/${slug}`,
    });
    expect(metadata.description).toBe(article!.description);
    expect(metadata.openGraph).toMatchObject({
      type: "article",
      url: `https://sofinancelab.xyz/blog/${slug}`,
      images: [
        {
          url: `https://sofinancelab.xyz/blog/${slug}/card.png`,
          alt: article!.hero.alt,
          width: 1600,
          height: 900,
        },
      ],
    });
    expect(blogArticleJsonLd(article!)).toMatchObject({
      "@graph": [
        {
          "@type": "BlogPosting",
          headline: article!.title,
          datePublished: "2026-12-19",
          dateModified: "2026-12-19",
          author: { "@type": "Organization", name: "SoFinance" },
          publisher: { "@type": "Organization", name: "SoFinance" },
          mainEntityOfPage: { "@id": `https://sofinancelab.xyz/blog/${slug}` },
        },
        { "@type": "BreadcrumbList" },
      ],
    });
  });

  it("publishes the Micron FQ1 semiconductor rally NVDAx article with a self canonical, sitemap lastmod, and the draft copy", async () => {
    const slug = "micron-fq1-semi-rally-nvdax-solana-pools";
    const article = getBlogArticle(slug);
    expect(article).not.toBeNull();
    expect(article?.title).toBe(
      "Semiconductor Surge Meets Onchain Liquidity: $NVDA +11.75%, Micron's $63.61B Q1, and $298K in Solana $NVDAx Pools",
    );
    expect(article?.description).toBe(
      "As SOX jumped +8.65%, $NVDA closed +11.75% at $137.77, and Micron reported $63.61B Q1 FY27 revenue, Solana's three active $NVDA / $NVDAx same-stock pools processed $298.2K in 24h volume.",
    );
    expect(article?.datePublished).toBe("2026-12-18");
    expect(article?.dateModified).toBe("2026-12-18");
    expect(article?.faq).toEqual([]);
    expect(article?.hero.src).toBe(`/blog/${slug}/card.png`);
    expect(article?.hero.alt).toMatch(/\$NVDA \+11\.75% on semi surge/);
    expect(article?.hero.alt).toMatch(/\$298\.2K volume/);
    for (const text of [
      "On 17 December 2026, semiconductor equities staged one of their sharpest single-session rallies",
      "**Micron Technology ($MU)** added another catalyst with its fiscal Q1 2027 earnings release",
      "- **Revenue:** $63.61 billion",
      "## What happened onchain on Solana",
      "| Meteora DLMM | 1 bps | $221.4K | $47.4K | $21.0 |",
      "| Raydium CLMM | 5 bps | $67.2K | $51.4K | $33.6 |",
      "| Orca Whirlpool | 4 bps | $9.7K | $6.5K | $3.6 |",
      "## Previewing ranges before opening",
      "[sofinancelab.xyz/pools/nvda-nvdax-meteora](https://sofinancelab.xyz/pools/nvda-nvdax-meteora)",
      "Not a prediction. Fees not guaranteed.*",
    ]) {
      expect(article?.body, text).toContain(text);
    }
    expect(article?.body).not.toContain("sofinance-gtm");
    expect(article?.body).not.toMatch(/^# /);
    const copy = [article!.title, article!.description, article!.hero.alt, article!.body].join("\n");
    const stripped = copy.replaceAll("Fees not guaranteed", "");
    expect(stripped.toLowerCase()).not.toContain("guaranteed");
    expect(englishCopyViolations(stripped)).toEqual([]);
    expect(copy).not.toMatch(/\b(LJ|Taiwan|Taipei|Asia)\b/);
    expect(copy).not.toMatch(/UTC\+8/);
    expect(getPublicPngSize(article!.hero.src)).toEqual({ width: 1600, height: 900 });
    expect(publicSitemapPaths()).toContain(`/blog/${slug}`);
    expect(buildLlmsTxt()).toContain(`[Blog: ${article!.title}](https://sofinancelab.xyz/blog/${slug}): ${article!.description}`);
    expect(publicSitemapEntries().find((entry) => entry.path === `/blog/${slug}`)).toMatchObject({
      lastModified: "2026-12-18",
      changeFrequency: "monthly",
    });
    expect(publicSitemapEntries().find((entry) => entry.path === "/blog")).toMatchObject({
      lastModified: "2026-12-29",
    });
    const xml = renderSitemapXml(toSitemapUrls(publicSitemapEntries()));
    const block = xml.split("<url>").find((part) => part.includes(`https://sofinancelab.xyz/blog/${slug}</loc>`));
    expect(block).toBeTruthy();
    expect(block!.indexOf("<lastmod>2026-12-18</lastmod>")).toBeGreaterThan(block!.indexOf("</loc>"));
    expect(block!.indexOf("<changefreq>monthly</changefreq>")).toBeGreaterThan(block!.indexOf("<lastmod>"));
    expect(block).not.toContain("xhtml:link");
    const html = renderToStaticMarkup(<BlogMarkdown body={article!.body} />);
    expect(html).toContain("Fees not guaranteed.");
    expect(html).toContain('href="/pools/nvda-nvdax-meteora"');
    const index = renderToStaticMarkup(await BlogIndexPage({ params: Promise.resolve({ locale: "en" }) }));
    expect(index).toContain(`href="/blog/${slug}"`);
    expect(index).toContain(article!.title);
    expect(index).toContain(article!.description);
    const metadata = blogArticleMetadata(article!);
    expect(metadata.alternates).toEqual({
      canonical: `https://sofinancelab.xyz/blog/${slug}`,
    });
    expect(metadata.description).toBe(article!.description);
    expect(metadata.openGraph).toMatchObject({
      type: "article",
      url: `https://sofinancelab.xyz/blog/${slug}`,
      images: [
        {
          url: `https://sofinancelab.xyz/blog/${slug}/card.png`,
          alt: article!.hero.alt,
          width: 1600,
          height: 900,
        },
      ],
    });
    expect(blogArticleJsonLd(article!)).toMatchObject({
      "@graph": [
        {
          "@type": "BlogPosting",
          headline: article!.title,
          datePublished: "2026-12-18",
          dateModified: "2026-12-18",
          author: { "@type": "Organization", name: "SoFinance" },
          publisher: { "@type": "Organization", name: "SoFinance" },
          mainEntityOfPage: { "@id": `https://sofinancelab.xyz/blog/${slug}` },
        },
        { "@type": "BreadcrumbList" },
      ],
    });
  });

  it("publishes the xStocks Hong Kong 88 stocks article with a self canonical, sitemap lastmod, and the draft copy", async () => {
    const slug = "xstocks-hong-kong-88-stocks-onchain-liquidity";
    const article = getBlogArticle(slug);
    expect(article).not.toBeNull();
    expect(article?.title).toBe(
      "xStocks adds 88 Hong Kong-listed stocks onchain: listings are step one, liquidity is step two",
    );
    expect(article?.description).toBe(
      "Payward's xStocks brought 88 Hong Kong-listed equities onchain. What changed, the numbers behind xStocks, and what same-stock pool depth on Solana looks like today.",
    );
    expect(article?.datePublished).toBe("2026-12-17");
    expect(article?.dateModified).toBe("2026-12-17");
    expect(article?.faq).toEqual([]);
    expect(article?.hero.src).toBe(`/blog/${slug}/card.png`);
    expect(article?.hero.alt).toMatch(/88 Hong Kong-listed stocks added as xStocks/);
    expect(article?.hero.alt).toMatch(/\$1\.2M volume/);
    for (const text of [
      "On 16 Dec 2026, Payward announced that xStocks deployed an initial 88 tokens",
      "## What's new",
      "- 88 Hong Kong-listed equities as xStocks",
      "$51B+ total transaction volume since the June 2025 launch",
      "668,000+ unique holders",
      "$1.1B+ assets under management",
      "## Listings are step one. Liquidity is step two.",
      "did $1.2M in 24h volume on about $799K of liquidity",
      "Fees not guaranteed.",
      "https://www.payward.com/press-release/xstocks-hong-kong-equities",
      "https://www.theblock.co/news/web3/2026-12-17-kraken-payward-hong-kong-equities-xstocks-455896",
      "https://www.ledgerinsights.com/krakens-xstocks-expands-to-hong-kong-korea-next/",
      "Explore same-stock pools: https://sofinancelab.xyz/pools",
    ]) {
      expect(article?.body, text).toContain(text);
    }
    expect(article?.body).not.toContain("sofinance-gtm");
    const copy = [article!.title, article!.description, article!.hero.alt, article!.body].join("\n");
    const stripped = copy.replaceAll("Fees not guaranteed", "");
    expect(stripped.toLowerCase()).not.toContain("guaranteed");
    expect(englishCopyViolations(stripped)).toEqual([]);
    expect(copy).not.toMatch(/\b(LJ|Taiwan|Taipei|Asia)\b/);
    expect(copy).not.toMatch(/UTC\+8/);
    expect(getPublicPngSize(article!.hero.src)).toEqual({ width: 1600, height: 900 });
    expect(publicSitemapPaths()).toContain(`/blog/${slug}`);
    expect(buildLlmsTxt()).toContain(`[Blog: ${article!.title}](https://sofinancelab.xyz/blog/${slug}): ${article!.description}`);
    expect(publicSitemapEntries().find((entry) => entry.path === `/blog/${slug}`)).toMatchObject({
      lastModified: "2026-12-17",
      changeFrequency: "monthly",
    });
    const xml = renderSitemapXml(toSitemapUrls(publicSitemapEntries()));
    const block = xml.split("<url>").find((part) => part.includes(`https://sofinancelab.xyz/blog/${slug}</loc>`));
    expect(block).toBeTruthy();
    expect(block!.indexOf("<lastmod>2026-12-17</lastmod>")).toBeGreaterThan(block!.indexOf("</loc>"));
    expect(block!.indexOf("<changefreq>monthly</changefreq>")).toBeGreaterThan(block!.indexOf("<lastmod>"));
    expect(block).not.toContain("xhtml:link");
    const html = renderToStaticMarkup(<BlogMarkdown body={article!.body} />);
    expect(html).toContain("Fees not guaranteed.");
    expect(html).toContain('href="https://www.payward.com/press-release/xstocks-hong-kong-equities"');
    const index = renderToStaticMarkup(await BlogIndexPage({ params: Promise.resolve({ locale: "en" }) }));
    expect(index).toContain(`href="/blog/${slug}"`);
    expect(index).toContain(article!.title);
    expect(index).toContain(article!.description);
    const metadata = blogArticleMetadata(article!);
    expect(metadata.alternates).toEqual({
      canonical: `https://sofinancelab.xyz/blog/${slug}`,
    });
    expect(metadata.description).toBe(article!.description);
    expect(metadata.openGraph).toMatchObject({
      type: "article",
      url: `https://sofinancelab.xyz/blog/${slug}`,
      images: [
        {
          url: `https://sofinancelab.xyz/blog/${slug}/card.png`,
          alt: article!.hero.alt,
          width: 1600,
          height: 900,
        },
      ],
    });
    expect(blogArticleJsonLd(article!)).toMatchObject({
      "@graph": [
        {
          "@type": "BlogPosting",
          headline: article!.title,
          datePublished: "2026-12-17",
          dateModified: "2026-12-17",
          author: { "@type": "Organization", name: "SoFinance" },
          publisher: { "@type": "Organization", name: "SoFinance" },
          mainEntityOfPage: { "@id": `https://sofinancelab.xyz/blog/${slug}` },
        },
        { "@type": "BreadcrumbList" },
      ],
    });
  });

  it("publishes the Oracle FQ2 AI-capex article with a self canonical, sitemap lastmod, and the approved copy", async () => {
    const slug = "oracle-fq2-ai-capex-stock-tokens";
    const article = getBlogArticle(slug);
    expect(article).not.toBeNull();
    expect(article?.title).toBe(
      "Oracle's AI-Capex Read: What's Confirmed, What's Noise, What ORCLx and NVDAx Holders Can Do",
    );
    expect(article?.description).toBe(
      "Oracle's fiscal Q2 2027: cloud infrastructure +146% to $10.0B, $30.8B of capex in one quarter, and a $638B backlog. What's confirmed, what's noise, and what ORCLx and NVDA/NVDAx holders on Solana can do.",
    );
    expect(article?.datePublished).toBe("2026-12-15");
    expect(article?.dateModified).toBe("2026-12-15");
    expect(article?.faq).toEqual([]);
    expect(article?.hero.src).toBe(`/blog/${slug}/card.png`);
    expect(article?.hero.alt).toMatch(/\$30\.8B of capex in one quarter/);
    expect(article?.hero.alt).toMatch(/\$117\.5K of 24h volume/);
    for (const text of [
      "Oracle reported fiscal Q2 2027",
      "cloud infrastructure revenue rose 146% to $10.0B",
      "remaining performance obligations (RPO) were $638B",
      "| Total revenue | $22.1B | +38% |",
      "Q2 capex: **$30.8B**",
      "Full-year FY27 capex guide: $90B to $95B, reaffirmed",
      "There is no same-stock Oracle pool yet.",
      "| Meteora DLMM | 1 bp | $52.3K | $117.5K |",
      "Fees are not guaranteed.",
      "Hold the stock. Collect the fees.",
      "](https://sofinancelab.xyz/pools)",
      "https://www.oracle.com/news/announcement/q2fy27-earnings-release-2026-12-14/",
      "https://www.sec.gov/Archives/edgar/data/1341439/000119312526495937/orcl-ex99_1.htm",
      "https://www.cnbc.com/2026/12/14/oracle-orcl-q2-earnings-report-2027.html",
      "https://sofinancelab.xyz/api/rwa-pairs",
      "not a prediction",
    ]) {
      expect(article?.body, text).toContain(text);
    }
    expect(article?.body).not.toMatch(/\*\*Gaps:\*\*/);
    expect(article?.body).not.toContain("sofinance-gtm");
    const copy = [article!.title, article!.description, article!.hero.alt, article!.body].join("\n");
    const stripped = copy.replaceAll("Fees are not guaranteed", "");
    expect(stripped.toLowerCase()).not.toContain("guaranteed");
    expect(englishCopyViolations(stripped)).toEqual([]);
    expect(copy).not.toMatch(/\b(LJ|Taiwan|Taipei|Asia)\b/);
    expect(copy).not.toMatch(/UTC\+8/);
    expect(getPublicPngSize(article!.hero.src)).toEqual({ width: 1600, height: 900 });
    expect(publicSitemapPaths()).toContain(`/blog/${slug}`);
    expect(buildLlmsTxt()).toContain(`[Blog: ${article!.title}](https://sofinancelab.xyz/blog/${slug}): ${article!.description}`);
    expect(publicSitemapEntries().find((entry) => entry.path === `/blog/${slug}`)).toMatchObject({
      lastModified: "2026-12-15",
      changeFrequency: "monthly",
    });
    const xml = renderSitemapXml(toSitemapUrls(publicSitemapEntries()));
    const block = xml.split("<url>").find((part) => part.includes(`https://sofinancelab.xyz/blog/${slug}</loc>`));
    expect(block).toBeTruthy();
    expect(block!.indexOf("<lastmod>2026-12-15</lastmod>")).toBeGreaterThan(block!.indexOf("</loc>"));
    expect(block!.indexOf("<changefreq>monthly</changefreq>")).toBeGreaterThan(block!.indexOf("<lastmod>"));
    expect(block).not.toContain("xhtml:link");
    const html = renderToStaticMarkup(<BlogMarkdown body={article!.body} />);
    expect(html).toContain("<table");
    expect(html).toContain("$30.8B");
    expect(html).toContain("$117.5K");
    expect(html).toContain("Fees are not guaranteed.");
    expect(html).toContain("not a prediction");
    expect(html).toContain('href="/pools"');
    expect(html).toContain('href="https://www.oracle.com/news/announcement/q2fy27-earnings-release-2026-12-14/"');
    const index = renderToStaticMarkup(await BlogIndexPage({ params: Promise.resolve({ locale: "en" }) }));
    expect(index).toContain(`href="/blog/${slug}"`);
    expect(index).toContain(article!.title);
    expect(index).toContain(article!.description);
    const metadata = blogArticleMetadata(article!);
    expect(metadata.alternates).toEqual({
      canonical: `https://sofinancelab.xyz/blog/${slug}`,
    });
    expect(metadata.description).toBe(article!.description);
    expect(metadata.openGraph).toMatchObject({
      type: "article",
      url: `https://sofinancelab.xyz/blog/${slug}`,
      images: [
        {
          url: `https://sofinancelab.xyz/blog/${slug}/card.png`,
          alt: article!.hero.alt,
          width: 1600,
          height: 900,
        },
      ],
    });
    expect(blogArticleJsonLd(article!)).toMatchObject({
      "@graph": [
        {
          "@type": "BlogPosting",
          headline: article!.title,
          datePublished: "2026-12-15",
          dateModified: "2026-12-15",
          author: { "@type": "Organization", name: "SoFinance" },
          publisher: { "@type": "Organization", name: "SoFinance" },
          mainEntityOfPage: { "@id": `https://sofinancelab.xyz/blog/${slug}` },
        },
        { "@type": "BreadcrumbList" },
      ],
    });
  });

  it("publishes the Fed, Broadcom and CPI article with a self canonical, sitemap lastmod, and the approved copy rules", async () => {
    const slug = "fed-broadcom-cpi-what-stock-token-holders-can-do";
    const article = getBlogArticle(slug);
    expect(article).not.toBeNull();
    const fedIndex = articles.findIndex((item) => item.slug === slug);
    expect(articles[fedIndex + 1]?.slug).toBe("boxabl-bxbl-tokenized-stock-solana");
    expect(article?.title).toBe(
      "Fed, Broadcom and CPI in 18 Hours: What's Confirmed, What's Noise, What Stock-Token Holders Can Do",
    );
    expect(article?.description).toBe(
      "The Fed's hike, Broadcom and Adobe results, and November CPI: what's confirmed, what's noise, and what stock-token holders can do. 10 Dec 2026.",
    );
    expect(article!.description.length).toBeLessThan(155);
    expect(article?.datePublished).toBe("2026-12-10");
    expect(article?.dateModified).toBe("2026-12-10");
    expect(article?.faq).toEqual([]);
    expect(article?.hero.src).toBe(`/blog/${slug}/hero.png`);
    expect(article?.hero.alt).toMatch(/Fed hike to 4 to 4.25 percent/);
    expect(article?.hero.alt).toMatch(/\$35\.4B/);
    for (const text of [
      "Three US market events land inside about 18 hours this week.",
      "The vote was 12-0.",
      "The median fed funds projection for end-2027 rose to 4.6%",
      "Treasury rates slipped",
      "fiscal Q4 revenue of $35.44B",
      "Shares fell 6.9% to $193.70",
      "$AVGOx: from $312.85",
      "November CPI is due 10 Dec at 08:30 ET",
      "a same-stock pool",
      "Est. fee APR, Best range",
      "24.0% on the Raydium CLMM AVGOx/AVGO pool",
      "93.5% on the Meteora DLMM NVDA/NVDAx pool",
      "Fees not guaranteed.",
      "Not financial advice.",
      "](/pools)",
      "](/blog/xstocks-multiplier-explained)",
      "https://www.federalreserve.gov/newsevents/pressreleases/monetary20261209a.htm",
      "https://www.cnbc.com/2026/12/09/broadcom-avgo-q4-2026-earnings-report.html",
      "https://www.marketbeat.com/instant-alerts/transcript-adobe-q4-earnings-call-highlights-2026-12-09/",
      "self-custodial",
    ]) {
      expect(article?.body, text).toContain(text);
    }
    expect(article?.body).not.toMatch(/\byields?\b/i);
    expect(article?.body).not.toMatch(/\bLJ\b/);
    const copy = [article!.title, article!.description, article!.hero.alt, article!.body].join("\n");
    expect(englishCopyViolations(copy)).toEqual([]);
    expect(copy).not.toMatch(/\b(LJ|Taiwan|Taipei|Asia)\b/);
    expect(copy).not.toMatch(/UTC\+8/);
    expect(copy).not.toMatch(/backtest|回測|open source|auto-rebalance|re-center|auto-manage/i);
    expect(getPublicPngSize(article!.hero.src)).toEqual({ width: 2000, height: 800 });
    expect(publicSitemapPaths()).toContain(`/blog/${slug}`);
    expect(buildLlmsTxt()).toContain(`[Blog: ${article!.title}](https://sofinancelab.xyz/blog/${slug}): ${article!.description}`);
    expect(publicSitemapEntries().find((entry) => entry.path === `/blog/${slug}`)).toMatchObject({
      lastModified: "2026-12-10",
      changeFrequency: "monthly",
    });
    expect(publicSitemapEntries().find((entry) => entry.path === "/blog")).toMatchObject({
      lastModified: "2026-12-29",
    });
    const xml = renderSitemapXml(toSitemapUrls(publicSitemapEntries()));
    const block = xml.split("<url>").find((part) => part.includes(`https://sofinancelab.xyz/blog/${slug}</loc>`));
    expect(block).toBeTruthy();
    expect(block!.indexOf("<lastmod>2026-12-10</lastmod>")).toBeGreaterThan(block!.indexOf("</loc>"));
    expect(block!.indexOf("<changefreq>monthly</changefreq>")).toBeGreaterThan(block!.indexOf("<lastmod>"));
    expect(block).not.toContain("xhtml:link");
    const html = renderToStaticMarkup(<BlogMarkdown body={article!.body} />);
    expect(html).toContain("<ul");
    expect(html).toContain("<ol");
    expect(html).toContain('href="/pools"');
    expect(html).toContain('href="/blog/xstocks-multiplier-explained"');
    expect(html).toContain('href="https://www.federalreserve.gov/newsevents/pressreleases/monetary20261209a.htm"');
    expect(html).toContain("$35.44B");
    const index = renderToStaticMarkup(await BlogIndexPage({ params: Promise.resolve({ locale: "en" }) }));
    expect(index).toContain(`href="/blog/${slug}"`);
    expect(index).toContain(article!.title);
    expect(index).toContain(article!.description);
    const metadata = blogArticleMetadata(article!);
    expect(metadata.alternates).toEqual({
      canonical: `https://sofinancelab.xyz/blog/${slug}`,
    });
    expect(metadata.description).toBe(article!.description);
    expect(metadata.openGraph).toMatchObject({
      type: "article",
      url: `https://sofinancelab.xyz/blog/${slug}`,
      images: [
        {
          url: `https://sofinancelab.xyz/blog/${slug}/hero.png`,
          alt: article!.hero.alt,
          width: 2000,
          height: 800,
        },
      ],
    });
    expect(blogArticleJsonLd(article!)).toMatchObject({
      "@graph": [
        {
          "@type": "BlogPosting",
          headline: article!.title,
          datePublished: "2026-12-10",
          dateModified: "2026-12-10",
          author: { "@type": "Organization", name: "SoFinance" },
          publisher: { "@type": "Organization", name: "SoFinance" },
          mainEntityOfPage: { "@id": `https://sofinancelab.xyz/blog/${slug}` },
        },
        { "@type": "BreadcrumbList" },
      ],
    });
  });

  it("publishes the BOXABL article with a self canonical, sitemap lastmod, and the approved copy rules", async () => {
    const slug = "boxabl-bxbl-tokenized-stock-solana";
    const article = getBlogArticle(slug);
    expect(article).not.toBeNull();
    const boxablIndex = articles.findIndex((item) => item.slug === slug);
    expect(articles[boxablIndex - 1]?.slug).toBe("fed-broadcom-cpi-what-stock-token-holders-can-do");
    expect(articles[boxablIndex + 1]?.slug).toBe("bitcoin-quantum-scare-what-holders-can-do");
    expect(article?.title).toBe("BOXABL ($BXBL) lands on Solana: one share, two tokens");
    expect(article?.description).toBe(
      "Tokenized BOXABL (BXBL) is live on Solana via Sunrise, issued by Backpack Securities. With xStocks' BXBLx already onchain, one Nasdaq share now has two Solana tokens.",
    );
    expect(article?.datePublished).toBe("2026-12-09");
    expect(article?.dateModified).toBe("2026-12-09");
    expect(article?.faq).toEqual([]);
    expect(article?.hero.src).toBe(`/blog/${slug}/hero.png`);
    expect(article?.hero.alt).toMatch(/one share, two tokens on Solana/);
    expect(article?.hero.alt).toMatch(/\$0\.793/);
    expect(article?.hero.alt).toMatch(/\$0\.801/);
    for (const text of [
      "a tokenized version of its stock is live on Solana through Sunrise",
      "Backpack Securities issues tokenized BXBL",
      "backed one-for-one by an existing Nasdaq-listed BOXABL share",
      "offered only outside the United States to eligible non-U.S. persons (Regulation S)",
      "xStocks already lists **BXBLx**",
      "BXBL at $0.793 and BXBLx at $0.801",
      "a liquidity position between them can collect trading fees",
      "hold the stock, collect the fees",
      "Not investment advice.",
    ]) {
      expect(article?.body, text).toContain(text);
    }
    expect(article?.body).not.toMatch(/\bAPR\b/);
    expect(article?.body).not.toMatch(/\bLJ\b/);
    const copy = [article!.title, article!.description, article!.hero.alt, article!.body].join("\n");
    const stripped = copy.replaceAll("Fees not guaranteed", "");
    for (const word of ["yield", "apy", "earn", "backtest", "guaranteed", "open source", "auto-rebalance", "re-center", "auto-manage", "passive income", "risk-free", "zero fees", "回測"]) {
      expect(stripped.toLowerCase(), word).not.toContain(word.toLowerCase());
    }
    expect(englishCopyViolations(copy)).toEqual([]);
    expect(copy).not.toMatch(/\b(LJ|Taiwan|Taipei|Asia)\b/);
    expect(copy).not.toMatch(/UTC\+8/);
    expect(getPublicPngSize(article!.hero.src)).toEqual({ width: 1600, height: 900 });
    expect(publicSitemapPaths()).toContain(`/blog/${slug}`);
    expect(buildLlmsTxt()).toContain(`[Blog: ${article!.title}](https://sofinancelab.xyz/blog/${slug}): ${article!.description}`);
    expect(publicSitemapEntries().find((entry) => entry.path === `/blog/${slug}`)).toMatchObject({
      lastModified: "2026-12-09",
      changeFrequency: "monthly",
    });
    const xml = renderSitemapXml(toSitemapUrls(publicSitemapEntries()));
    const block = xml.split("<url>").find((part) => part.includes(`https://sofinancelab.xyz/blog/${slug}</loc>`));
    expect(block).toBeTruthy();
    expect(block!.indexOf("<lastmod>2026-12-09</lastmod>")).toBeGreaterThan(block!.indexOf("</loc>"));
    expect(block!.indexOf("<changefreq>monthly</changefreq>")).toBeGreaterThan(block!.indexOf("<lastmod>"));
    expect(block).not.toContain("xhtml:link");
    const html = renderToStaticMarkup(<BlogMarkdown body={article!.body} />);
    expect(html).toContain("<ul");
    expect(html).toContain("Backpack Securities issues tokenized BXBL");
    expect(html).toContain("$0.793");
    const index = renderToStaticMarkup(await BlogIndexPage({ params: Promise.resolve({ locale: "en" }) }));
    expect(index).toContain(`href="/blog/${slug}"`);
    expect(index).toContain(article!.title);
    expect(index).toContain(article!.description);
    const metadata = blogArticleMetadata(article!);
    expect(metadata.alternates).toEqual({
      canonical: `https://sofinancelab.xyz/blog/${slug}`,
    });
    expect(metadata.description).toBe(article!.description);
    expect(metadata.openGraph).toMatchObject({
      type: "article",
      url: `https://sofinancelab.xyz/blog/${slug}`,
      images: [
        {
          url: `https://sofinancelab.xyz/blog/${slug}/hero.png`,
          alt: article!.hero.alt,
          width: 1600,
          height: 900,
        },
      ],
    });
    expect(blogArticleJsonLd(article!)).toMatchObject({
      "@graph": [
        {
          "@type": "BlogPosting",
          headline: article!.title,
          datePublished: "2026-12-09",
          dateModified: "2026-12-09",
          author: { "@type": "Organization", name: "SoFinance" },
          publisher: { "@type": "Organization", name: "SoFinance" },
          mainEntityOfPage: { "@id": `https://sofinancelab.xyz/blog/${slug}` },
        },
        { "@type": "BreadcrumbList" },
      ],
    });
  });

  it("publishes the BTC quantum article with a self canonical, sitemap lastmod, the approved copy rules and its sources", async () => {
    const slug = "bitcoin-quantum-scare-what-holders-can-do";
    const article = getBlogArticle(slug);
    expect(article).not.toBeNull();
    expect(article?.title).toBe("BTC's Quantum Scare: What's Confirmed, What's Rumor, and What Holders Can Do");
    expect(article!.description.length).toBeLessThan(155);
    expect(article?.datePublished).toBe("2026-12-05");
    expect(article?.dateModified).toBe("2026-12-05");
    expect(article?.faq).toEqual([]);
    expect(article?.hero.src).toBe(`/blog/${slug}/hero.png`);
    expect(article?.hero.alt).toMatch(/6\.9M BTC/);
    for (const text of [
      "do not present an immediate and widespread threat",
      "Can confirm we do not have this result.",
      "We are not aware of any concrete attacks, and have no non-public information.",
      "No public result demonstrates a practical attack on secp256k1.",
      "Fees not guaranteed.",
      "Not financial advice.",
      "](/pools)",
      "self-custodial",
      "https://www.cnbc.com/2026/12/04/bitcoin-faces-a-race-against-time-to-prepare-for-quantum-threat.html",
      "https://groups.google.com/g/bitcoindev/c/5f2hUqD60ic",
      "https://arxiv.org/abs/2603.28846",
      "https://x.com/drakefjustin/status/2128545577956782355",
    ]) {
      expect(article?.body, text).toContain(text);
    }
    expect(article?.body).toMatch(/Est\. fee APR, Best range: \d+\.\d%/);
    expect(article?.body).toMatch(/7 days, \d+ \w+ to \d+ \w+ 00:00 UTC/);
    expect(article?.body).not.toMatch(/\bLJ\b/);
    const copy = [article!.title, article!.description, article!.hero.alt, article!.body].join("\n");
    const stripped = copy.replaceAll("Fees not guaranteed", "");
    for (const word of ["yield", "apy", "backtest", "guaranteed", "open source", "auto-rebalance", "re-center", "passive income", "risk-free", "zero fees"]) {
      expect(stripped.toLowerCase(), word).not.toContain(word);
    }
    expect(stripped).not.toMatch(/\bearn(s|ed|ing|ings)?\b/i);
    expect(copy).not.toMatch(/\b(LJ|Taiwan|Taipei|Asia)\b/);
    expect(copy).not.toMatch(/UTC\+8/);
    expect(getPublicPngSize(article!.hero.src)).toEqual({ width: 2000, height: 800 });
    expect(publicSitemapPaths()).toContain(`/blog/${slug}`);
    expect(publicSitemapEntries().find((entry) => entry.path === `/blog/${slug}`)).toMatchObject({
      lastModified: "2026-12-05",
      changeFrequency: "monthly",
    });
    const xml = renderSitemapXml(toSitemapUrls(publicSitemapEntries()));
    const block = xml.split("<url>").find((part) => part.includes(`https://sofinancelab.xyz/blog/${slug}</loc>`));
    expect(block).toBeTruthy();
    expect(block!.indexOf("<lastmod>2026-12-05</lastmod>")).toBeGreaterThan(block!.indexOf("</loc>"));
    const html = renderToStaticMarkup(<BlogMarkdown body={article!.body} />);
    expect(html).toContain('href="/pools"');
    expect(html).toContain('href="https://arxiv.org/abs/2603.28846"');
    const index = renderToStaticMarkup(await BlogIndexPage({ params: Promise.resolve({ locale: "en" }) }));
    expect(index).toContain(`href="/blog/${slug}"`);
    expect(index).toContain(article!.title);
    const metadata = blogArticleMetadata(article!);
    expect(metadata.alternates).toEqual({ canonical: `https://sofinancelab.xyz/blog/${slug}` });
    expect(metadata.openGraph).toMatchObject({
      type: "article",
      url: `https://sofinancelab.xyz/blog/${slug}`,
      images: [{ url: `https://sofinancelab.xyz/blog/${slug}/hero.png`, alt: article!.hero.alt, width: 2000, height: 800 }],
    });
    expect(blogArticleJsonLd(article!)).toMatchObject({
      "@graph": [
        {
          "@type": "BlogPosting",
          headline: article!.title,
          datePublished: "2026-12-05",
          dateModified: "2026-12-05",
          mainEntityOfPage: { "@id": `https://sofinancelab.xyz/blog/${slug}` },
        },
        { "@type": "BreadcrumbList" },
      ],
    });
  });

  it("parses optional cta frontmatter on the five priority articles and points at real routes", () => {
    const href = "/pools/spcx-spcxx-raydium-1bps?amount=100&preset=tight";
    const expected = {
      "solana-tokenized-stocks-235m-holders-raydium-10b": { href, label: "Explore live same-stock pools", note: "Single-token deposit, no performance fee, free exit." },
      "building-sofinance-same-stock-lp-and-ai-agent-on-solana": { href, label: "Preview the top same-stock pool", note: "Read live pools with no token required; sign locally from your wallet." },
      "anthropic-ant-record-close-xstocks-frxusd-same-stock-lp": { href, label: "Preview the top same-stock pool", note: "Single-token deposit, no performance fee, free exit." },
      "spacex-starship-double-catch-spcx-spcxx-pool": { href, label: "Preview SPCX / SPCXx pool (Raydium 1 bps)", note: "Single-token deposit, no performance fee, free exit." },
      "micron-fq1-semi-rally-nvdax-solana-pools": { href, label: "Preview the top same-stock pool", note: "Single-token deposit, no performance fee, free exit." },
    } as const;
    for (const [slug, cta] of Object.entries(expected)) {
      const article = getBlogArticle(slug);
      expect(article?.cta, slug).toEqual(cta);
      expect(englishCopyViolations(cta.label), cta.label).toEqual([]);
      expect(englishCopyViolations(cta.note), cta.note).toEqual([]);
    }
    expect(getBlogArticle("dex-evolution")?.cta).toBeUndefined();
    const html = renderToStaticMarkup(<BlogArticleView article={getBlogArticle("micron-fq1-semi-rally-nvdax-solana-pools")!} />);
    expect(html).toContain('data-testid="blog-article-cta"');
    expect(html).toContain('href="/pools/spcx-spcxx-raydium-1bps?amount=100&amp;preset=tight"');
    expect(html).toContain("Preview the top same-stock pool");
    expect(html).toContain("Single-token deposit, no performance fee, free exit.");
    expect(renderToStaticMarkup(<BlogArticleView article={getBlogArticle("dex-evolution")!} />)).not.toContain('data-testid="blog-article-cta"');
  });

  it("keeps the article body on the same full-width column as the title and hero image", () => {
    const src = readFileSync(resolve("src/components/blog/blog-article-view.tsx"), "utf8");
    expect(src).not.toMatch(/mx-auto\s+mt-3\s+max-w-3xl/);
    expect(src).toContain('className="mt-3 w-full rounded-[28px]');
    expect(src).toContain("<PageHeader");
    expect(src).not.toMatch(/rounded-\[28px\] bg-cream p-6 text-ink/);
    expect(src).toContain("<figure className=\"mt-3 overflow-hidden rounded-[28px]");
  });
});
