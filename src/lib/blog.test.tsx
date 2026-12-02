import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { publicSitemapPaths } from "@/lib/public-sitemap";
import { BlogMarkdown } from "@/components/blog/blog-markdown";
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
    expect(articles[0]?.slug).toBe(slug);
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
    expect(article?.body).not.toContain("utm_source");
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

  it("keeps the article body on the same full-width column as the title and hero image", () => {
    const src = readFileSync(resolve("src/components/blog/blog-article-view.tsx"), "utf8");
    expect(src).not.toMatch(/mx-auto\s+mt-3\s+max-w-3xl/);
    expect(src).toContain('className="mt-3 w-full rounded-[28px]');
    expect(src).toContain("<PageHeader");
    expect(src).not.toMatch(/rounded-\[28px\] bg-cream p-6 text-ink/);
    expect(src).toContain("<figure className=\"mt-3 overflow-hidden rounded-[28px]");
  });
});
