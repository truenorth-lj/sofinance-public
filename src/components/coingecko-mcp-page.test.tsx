import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { LocaleProvider } from "@/i18n/locale-context";
import { chineseCopyViolations, englishCopyViolations } from "@/i18n/lint/copy-rules";
import { getT } from "@/i18n/server";
import { CANONICAL_SITE_URL } from "@/lib/public-urls";
import { OG_IMAGE } from "@/lib/seo";
import {
  COINGECKO_MCP_CLAUDE,
  COINGECKO_MCP_DEMO_URL,
  COINGECKO_MCP_QUICKSTART,
  COINGECKO_MCP_REPO_URL,
  COINGECKO_MCP_TOOL_NAMES,
  HOSTED_MCP_CODE_URL,
} from "@/lib/coingecko-mcp-intro";

vi.mock("next/navigation", () => ({ usePathname: () => "/mcp" }));

vi.mock("@/components/ink", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/components/ink")>()),
  InkNav: () => null,
}));

import McpIntroPage, { generateMetadata } from "@/app/[locale]/mcp/page";

const visible = (html: string) =>
  html.replace(/<script[\s\S]*?<\/script>/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();

const enParams = { params: Promise.resolve({ locale: "en" }) };
const zhParams = { params: Promise.resolve({ locale: "zh-hans" }) };

const enHtml = renderToStaticMarkup(<LocaleProvider locale="en">{await McpIntroPage(enParams)}</LocaleProvider>);
const zhHtml = renderToStaticMarkup(<LocaleProvider locale="zh-hans">{await McpIntroPage(zhParams)}</LocaleProvider>);

describe("/mcp intro", () => {
  it("says what the server does, in the order a judge can scan", () => {
    const text = visible(enHtml);
    const hero = text.indexOf("SoFinance CoinGecko RWA MCP");
    const why = text.indexOf("Why we built it");
    const how = text.indexOf("How it works");
    const tools = text.indexOf("Sixteen tools on the agent path.");
    const install = text.indexOf("For Claude Code and Cursor.");
    const code = text.indexOf("Where the code is");
    const cta = text.indexOf("From an agent, or in the app");
    expect(hero).toBeGreaterThanOrEqual(0);
    expect(why).toBeGreaterThan(hero);
    expect(how).toBeGreaterThan(why);
    expect(tools).toBeGreaterThan(how);
    expect(install).toBeGreaterThan(tools);
    expect(code).toBeGreaterThan(install);
    expect(cta).toBeGreaterThan(code);
    expect(text).toContain("An MCP server that lets an AI agent read CoinGecko on-chain data, pick a Solana same-stock pool, and open, add to, reduce and close an LP position, USDC in and USDC out.");
    expect(text).toContain("partial MCP that could read data and prepare transactions");
    expect(text).toContain("From 1 December 2026 the SoFinance team built the full agent path");
    expect(text).toContain("historical fee data");
    expect(text).not.toMatch(/no MCP|did not have an MCP|without an MCP|had no MCP/i);
  });

  it("lists the sixteen README tool names, grouped", () => {
    expect(COINGECKO_MCP_TOOL_NAMES).toHaveLength(16);
    const text = visible(enHtml);
    for (const name of COINGECKO_MCP_TOOL_NAMES) expect(text, name).toContain(name);
    expect(text).toContain("Market");
    expect(text).toContain("Reduce/Close");
    expect(text).toContain("Verify");
  });

  it("copies the README install commands and does not invent a package", () => {
    const decoded = enHtml.replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, "&");
    expect(decoded).toContain(COINGECKO_MCP_QUICKSTART);
    expect(decoded).toContain(COINGECKO_MCP_CLAUDE);
    expect(COINGECKO_MCP_QUICKSTART).toBe([
      "git clone https://github.com/sofinancelab/sofinance-coingecko-mcp.git",
      "cd sofinance-coingecko-mcp",
      "npm install",
      "cp .env.example .env",
      "npm test",
      "npm run mcp",
    ].join("\n"));
    expect(visible(enHtml)).toContain("cursor.mcp.json");
    expect(enHtml).not.toContain("npx sofinance");
  });

  it("links the repo, the demo, the app and the existing AI agents page", () => {
    expect(enHtml).toContain(`href="${COINGECKO_MCP_REPO_URL}"`);
    expect(enHtml).toContain(`href="${COINGECKO_MCP_DEMO_URL}"`);
    expect(enHtml).toContain('href="/app"');
    expect(enHtml).toContain('href="/app/ai"');
    expect(enHtml).toContain('rel="noopener noreferrer"');
    expect(enHtml).toContain('target="_blank"');
    expect(zhHtml).toContain('href="/app/ai"');
    expect(zhHtml).toContain('href="/app"');
    expect(zhHtml).not.toContain('href="/zh-hans/app');
    expect(zhHtml).toContain('href="/zh-hans/mcp"');
  });

  it("says the code is on GitHub and links each server's path", () => {
    expect(visible(enHtml)).toContain("Where the code is");
    expect(visible(enHtml)).toContain("The code is on GitHub.");
    expect(visible(enHtml)).toContain("CoinGecko RWA MCP, the server on this page");
    expect(visible(enHtml)).toContain("The server at sofinancelab.xyz/api/mcp");
    expect(visible(zhHtml)).toContain("代码在哪里");
    expect(visible(zhHtml)).toContain("代码在 GitHub 上。");
    expect(visible(zhHtml)).toContain("本页的 CoinGecko RWA MCP 服务器");
    expect(visible(zhHtml)).toContain("sofinancelab.xyz/api/mcp 的服务器");
    for (const html of [enHtml, zhHtml]) {
      const section = html.slice(html.indexOf('id="mcp-code-title"'), html.indexOf('id="mcp-cta-title"'));
      expect(section).toContain(`href="${COINGECKO_MCP_REPO_URL}"`);
      expect(section).toContain(`href="${HOSTED_MCP_CODE_URL}"`);
      expect(section).toContain(COINGECKO_MCP_REPO_URL);
      expect(section).toContain(HOSTED_MCP_CODE_URL);
      expect(section).toContain('rel="noopener noreferrer"');
      expect(section.toLowerCase()).not.toContain("open source");
    }
  });

  it("credits GeckoTerminal next to the market step and skips the fee line when no APR number is shown", () => {
    const text = visible(enHtml);
    expect(text).toContain("Source: GeckoTerminal · Powered by CoinGecko API");
    expect(text).toContain("GeckoTerminal, Powered by CoinGecko API");
    expect(text).not.toMatch(/\d+(?:\.\d+)?%/);
    expect(text).not.toContain("Est. fee APR");
    expect(text).not.toContain("guaranteed");
  });

  it("keeps banned wording and private names out of both locales", () => {
    expect(englishCopyViolations(visible(enHtml))).toEqual([]);
    expect(chineseCopyViolations(visible(zhHtml))).toEqual([]);
    // The page's own source: the entry file plus the section views split out into src/components/coingecko-mcp/.
    const pageSource = ["coingecko-mcp-page.tsx", ...readdirSync(resolve("src/components/coingecko-mcp")).map((name) => `coingecko-mcp/${name}`).sort()]
      .map((file) => readFileSync(resolve("src/components", file), "utf8"))
      .join("\n");
    const blob = `${visible(enHtml)} ${visible(zhHtml)} ${pageSource}`.replaceAll(HOSTED_MCP_CODE_URL, "");
    expect(blob).not.toMatch(/truenorth|LIANGJIE|liliangjya|\bLJ\b/i);
    expect(blob).not.toMatch(/零费用|免费|免手续费|收益率|自动管理|自動管理/);
    expect(visible(zhHtml)).toContain("部分 MCP");
    expect(visible(zhHtml)).toContain("历史手续费数据");
    expect(visible(zhHtml)).toContain("Source: GeckoTerminal · Powered by CoinGecko API");
  });

  it("uses one h1, the marketing footer, and static metadata with the default share image", async () => {
    expect(enHtml.match(/<h1[\s>]/g)).toHaveLength(1);
    expect(enHtml).toContain('data-testid="site-footer"');
    expect(enHtml).toContain('href="/mcp"');
    expect(readFileSync(resolve("src/app/[locale]/mcp/page.tsx"), "utf8")).toContain('export const dynamic = "force-static"');

    const en = await generateMetadata(enParams);
    const zh = await generateMetadata(zhParams);
    expect(en.title).toEqual({ absolute: "SoFinance CoinGecko RWA MCP" });
    expect(en.description).toContain("USDC in and USDC out");
    expect(en.alternates).toEqual({
      canonical: "/mcp",
      languages: { en: "/mcp", "zh-Hans": "/zh-hans/mcp", "x-default": "/mcp" },
    });
    expect(zh.alternates).toEqual({ ...en.alternates, canonical: "/zh-hans/mcp" });
    expect(en.openGraph).toMatchObject({ images: [{ url: OG_IMAGE.url, width: 1200, height: 630 }] });
    expect(zh.title).toEqual({ absolute: "SoFinance CoinGecko RWA MCP" });
  });

  it("ships SoftwareApplication and BreadcrumbList JSON-LD and leaves canonical and hreflang unchanged", async () => {
    const banned = /backtest|\bearn(?:s|ed|ing)?\b|\byields?\b|\bAPY\b|guaranteed|open source|auto-rebalance|免费|收益率|保证/i;
    const blocks = (html: string) => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
    const cases = [
      { html: enHtml, locale: "en" as const, url: `${CANONICAL_SITE_URL}/mcp`, home: "Home" },
      { html: zhHtml, locale: "zh-hans" as const, url: `${CANONICAL_SITE_URL}/zh-hans/mcp`, home: "首页" },
    ];

    for (const { html, locale, url, home } of cases) {
      const found = blocks(html);
      expect(found, locale).toHaveLength(1);
      const jsonLd = JSON.parse(found[0]![1]!.replace(/\\u003c/g, "<"));
      expect(jsonLd["@context"]).toBe("https://schema.org");
      const graph = jsonLd["@graph"] as Record<string, unknown>[];
      expect(graph.map((node) => node["@type"])).toEqual(["SoftwareApplication", "BreadcrumbList"]);
      const copy = getT(locale, "mcp");
      expect(graph[0]).toMatchObject({
        "@type": "SoftwareApplication",
        name: copy("metaTitle"),
        description: copy("metaDescription"),
        url,
        applicationCategory: "DeveloperApplication",
        operatingSystem: "Any",
        inLanguage: locale === "en" ? "en" : "zh-Hans",
      });
      expect(graph[0]).not.toHaveProperty("offers");
      expect(JSON.stringify(graph[0])).not.toMatch(/"price"|"priceCurrency"/);
      expect(visible(html)).toContain(copy("metaTitle"));
      expect(visible(html)).toContain(copy("metaDescription"));
      expect(graph[1]).toEqual({
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: home, item: CANONICAL_SITE_URL },
          { "@type": "ListItem", position: 2, name: "MCP", item: url },
        ],
      });
      expect(JSON.stringify(jsonLd)).not.toMatch(banned);
      expect(html).toContain('type="application/ld+json"');
      expect(html).toContain('"@type":"SoftwareApplication"');
      expect(html).toContain('"@type":"BreadcrumbList"');
    }

    const en = await generateMetadata(enParams);
    const zh = await generateMetadata(zhParams);
    expect(en.alternates).toEqual({
      canonical: "/mcp",
      languages: { en: "/mcp", "zh-Hans": "/zh-hans/mcp", "x-default": "/mcp" },
    });
    expect(zh.alternates).toEqual({ ...en.alternates, canonical: "/zh-hans/mcp" });
  });
});
