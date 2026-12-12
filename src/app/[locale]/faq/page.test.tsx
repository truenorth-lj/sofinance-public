import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { englishCopyViolations } from "@/i18n/lint/copy-rules";
import { FAQ_COMPOUND_REBALANCE, FAQ_ITEMS, FAQ_SECTIONS } from "@/lib/faq";
import { DEFAULT_SWAP_FEE_BPS } from "@sofinance/engine/swap/fee";
import { OPEN_FEE_BPS } from "@sofinance/engine/protocols/uniswap-v4/open-constants";
import { RHC_EXPLORER_TX } from "@/lib/dex/uniswap-v4-rhc/wallet/open-execute";
import { listToolDefinitions } from "@/mcp/tool-definitions";

vi.mock("next/navigation", () => ({ usePathname: () => "/faq" }));

vi.mock("@/components/ink", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/components/ink")>()),
  InkNav: () => null,
}));

import FaqPage from "./page";

const decode = (html: string) =>
  html.replace(/<[^>]+>/g, " ").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ");

const html = renderToStaticMarkup(await FaqPage({ params: Promise.resolve({ locale: "en" }) }));

describe("/faq", () => {
  const jsonLd = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)![1]!.replace(/\\u003c/g, "<"));

  it("ships FAQPage JSON-LD that matches the visible questions and answers exactly", () => {
    expect(jsonLd["@type"]).toBe("FAQPage");
    expect(jsonLd.url).toBe("https://sofinancelab.xyz/faq");
    expect(jsonLd.mainEntity).toHaveLength(FAQ_ITEMS.length);
    const visible = decode(html.replace(/<script[\s\S]*?<\/script>/, ""));
    for (const [index, item] of FAQ_ITEMS.entries()) {
      expect(jsonLd.mainEntity[index]).toEqual({
        "@type": "Question",
        name: item.question,
        acceptedAnswer: { "@type": "Answer", text: item.answer },
      });
      expect(visible).toContain(item.question);
      expect(visible).toContain(item.answer);
    }
    expect(FAQ_SECTIONS.length).toBe(3);
  });

  it("covers Robinhood Chain and keeps the public-copy rules", () => {
    const copy = FAQ_ITEMS.map((item) => `${item.question} ${item.answer}`).join("\n");
    expect(copy).toContain("Robinhood Chain");
    expect(copy).toContain("Uniswap v4");
    expect(copy).toContain("Meteora DLMM");
    expect(copy).toContain("11 Uniswap v4 pools");
    expect(copy).not.toMatch(/\byield|\bearn/i);
    expect(copy).not.toMatch(/open[- ]source|github|Turnkey|0-SOL|zero[- ]SOL|fee wallet|Taiwan|prototype/i);
    expect(copy.replaceAll("0.10%", "")).not.toMatch(/\d\s*%/); // only the fixed 0.10% fee, never an APR figure
    expect(copy).not.toContain("yield-and-apr");
  });

  it("states only claims the code backs (fees, wallets, explorers, MCP scope)", () => {
    const answer = (question: string) => FAQ_ITEMS.find((item) => item.question === question)!.answer;
    // 0.10% is the Solana default and the Robinhood Chain code constant.
    expect(DEFAULT_SWAP_FEE_BPS).toBe(10);
    expect(OPEN_FEE_BPS).toBe(10n);
    const cost = answer("How much does SoFinance cost?");
    expect(cost).toContain("On Solana:");
    expect(cost).toContain("On Robinhood Chain:");
    expect(cost).toContain("closing a position has no SoFinance fee");
    expect(cost).toContain("no option to convert them to USDC");
    // Wallets: no adapters are registered by name, so only "such as Phantom"; RHC = EIP-6963, MetaMask first.
    const wallets = answer("Which wallet do I need?");
    expect(wallets).toContain("such as Phantom");
    expect(wallets).toContain("EIP-6963");
    expect(wallets).not.toMatch(/Solflare|Backpack/);
    // Explorers: the hosts the UI links to.
    const custody = answer("Is SoFinance custodial? What if the site goes offline?");
    expect(custody).toContain("solscan.io");
    expect(custody).toContain(new URL(RHC_EXPLORER_TX).host);
    // Solana writes stay Solana. The two Base stock reads may name Uniswap v4.
    // build_add_liquidity_tx prepares an unsigned Base transaction and is not read-only.
    // Robinhood Chain still has no MCP tool.
    const tools = [...listToolDefinitions("http"), ...listToolDefinitions("stdio")];
    const baseRead = new Set(["list_base_stock_pools", "suggest_range"]);
    const basePrepare = new Set(["build_add_liquidity_tx"]);
    const baseTools = tools.filter((tool) => baseRead.has(tool.name) || basePrepare.has(tool.name));
    const other = JSON.stringify(tools.filter((tool) => !baseRead.has(tool.name) && !basePrepare.has(tool.name)));
    expect(other).not.toMatch(/robinhood|uniswap|univ4|rhc/i);
    expect([...new Set(baseTools.map((tool) => tool.name))].sort()).toEqual(["build_add_liquidity_tx", "list_base_stock_pools", "suggest_range"]);
    for (const tool of baseTools) {
      expect(tool.annotations?.readOnlyHint, tool.name).toBe(baseRead.has(tool.name));
      expect(JSON.stringify(tool), tool.name).not.toMatch(/robinhood|univ4|\brhc\b/i);
    }
    const agent = answer("Can an AI agent use SoFinance for me?");
    expect(agent).toContain("two read-only Base tools");
    expect(agent).toContain("They do not prepare a transaction");
    expect(agent).toContain("third Base tool");
    expect(agent).toContain("Robinhood Chain pools are not available through the MCP server");
  });

  it("makes no issuer-controls / freezing claim in the answers or the FAQPage JSON-LD", () => {
    const text = JSON.stringify(jsonLd) + FAQ_ITEMS.map((item) => item.answer).join(" ");
    expect(text).not.toMatch(/issuer controls|freezing|freeze/i);
  });

  it("keeps the compound question on the shared FAQ source and the copy-rules linter", () => {
    expect(FAQ_ITEMS).toContain(FAQ_COMPOUND_REBALANCE);
    expect(englishCopyViolations(`${FAQ_COMPOUND_REBALANCE.question} ${FAQ_COMPOUND_REBALANCE.answer}`)).toEqual([]);
  });

  it("is a static page", () => {
    expect(readFileSync(resolve("src/app/[locale]/faq/page.tsx"), "utf8")).toContain('export const dynamic = "force-static"');
  });
});
