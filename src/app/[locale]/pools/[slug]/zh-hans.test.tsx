import { type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { HomepagePool, HomepagePoolsSnapshot } from "@/lib/homepage-pools";
import { USDC_MINT, USDT_MINT } from "@/lib/rwa-allowlist";

const { loadHomepagePoolsSnapshot, nav } = vi.hoisted(() => ({ loadHomepagePoolsSnapshot: vi.fn(), nav: { pathname: "/zh-hans/pools/tsla-tslax" } }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NEXT_NOT_FOUND"); }, usePathname: () => nav.pathname }));
vi.mock("next/server", () => ({ connection: async () => undefined }));
vi.mock("@/lib/homepage-pools-snapshot", () => ({ loadHomepagePoolsSnapshot }));

import PublicPoolSlugPage, { generateMetadata } from "./page";
import { generateMetadata as poolsListMetadata } from "@/app/[locale]/app/rwa-pairs/layout";
import { PublicPoolsTable } from "@/components/public-pools-table";
import { OpenButton, PoolTable } from "@/components/unified-pools/pool-list";
import { isCovered } from "@/i18n/coverage";
import { chineseCopyViolations } from "@/i18n/lint/copy-rules";
import { LocaleProvider } from "@/i18n/locale-context";
import { chromeMessages } from "@/i18n/chrome";
import { POOLS_COPY, type PoolsCopy } from "@/lib/pools-copy";
import { publicPoolDetailHrefs } from "@/lib/public-pool-pages";
import { publicPoolsItemListJsonLd } from "@/lib/public-pools-table";

const pool = (extra: Partial<HomepagePool> & Pick<HomepagePool, "key" | "protocol" | "poolAddress" | "symbolA" | "symbolB">): HomepagePool => ({
  chain: "solana", pairLabel: `${extra.symbolA}/${extra.symbolB}`, nameA: extra.symbolA, nameB: extra.symbolB,
  mintA: `${extra.symbolA}-mint`, mintB: `${extra.symbolB}-mint`, feeTierBps: 25, tvlUsd: 50_000, volume24hUsd: 2_000, poolFeeApr24hPct: 12, ...extra,
});
const tsla = pool({ key: "solana:tsla-raydium", protocol: "raydium-clmm", poolAddress: "tsla-raydium", symbolA: "TSLAx", symbolB: "TSLA" });
const snapshot: HomepagePoolsSnapshot = {
  pools: [
    tsla,
    pool({ key: "solana:tsla-meteora", protocol: "meteora-dlmm", poolAddress: "tsla-meteora", symbolA: "TSLAx", symbolB: "TSLA" }),
    pool({ key: "solana:usdc-usdt", protocol: "raydium-clmm", poolAddress: "usdc-usdt-pool", symbolA: "USDC", symbolB: "USDT", mintA: USDC_MINT, mintB: USDT_MINT }),
  ],
  apr7d: { "solana:tsla-raydium": 10, "solana:tsla-meteora": 11, "solana:usdc-usdt": 40 },
  updated: [],
};

const renderZh = (node: ReactNode) => renderToStaticMarkup(<LocaleProvider locale="zh-hans">{node}</LocaleProvider>);
const params = (locale: string, slug = "tsla-tslax") => ({ params: Promise.resolve({ locale, slug }) });
const digits = (text: string) => (text.match(/\d[\d,.]*/g) ?? []).sort();

/** Every string in a copy object, with the functions called on fixed sample arguments. */
function strings(copy: PoolsCopy): string[] {
  const out: string[] = [];
  const walk = (value: unknown) => {
    if (typeof value === "string") out.push(value);
    else if (typeof value === "function") {
      const fn = value as (...args: unknown[]) => unknown;
      out.push(String(fn.length >= 4 ? fn("TSLAx / TSLA", "Raydium", "Solana", false) : fn.length === 3 ? fn("Solana", "Raydium", "0.25%") : fn.length === 2 ? fn("TSLAx / TSLA", "Raydium") : fn(3)));
      if (fn.length >= 4) out.push(String(fn("SOL / hSOL", "Raydium", "Solana", true)));
      if (fn.length === 3) out.push(String(fn("TSLAx / TSLA", "Solana", null)));
    } else if (value && typeof value === "object") Object.values(value).forEach(walk);
  };
  // `notes` take structured arguments; they are sampled in noteStrings.
  const { notes, ...rest } = copy;
  walk(rest);
  return [...out, ...noteStrings(notes)];
}

const FAIR = { shares: [{ symbol: "AAPLx", multiplier: "1.0038" }, { symbol: "AAPL", multiplier: "1.0005" }], fair: { first: "AAPLx", amount: "1.0033", second: "AAPL" } };

function noteStrings(notes: PoolsCopy["notes"]): string[] {
  return [
    notes.fair(FAIR), notes.fair({ shares: [], fair: FAIR.fair }),
    ...["Micro", "Tight (±0.05%)", "Standard (±0.3%)", "Wide (±1%)", "Min (±10 ticks)"].map(notes.range),
    notes.volume("2.4", "hot"), notes.volume("0.3", "cold"),
    notes.missing(true), notes.missing(false), notes.degradedData, notes.dynamicFee,
  ];
}

describe("zh pool notes", () => {
  it("words the multiplier note, range chips, volume note and missing reasons in Chinese with the same numbers", () => {
    const zh = POOLS_COPY["zh-hans"].notes;
    expect(zh.fair(FAIR)).toBe("1 AAPLx = 1.0038 股。1 AAPL = 1.0005 股。合理价格：1 AAPLx ≈ 1.0033 AAPL");
    expect(zh.fair({ shares: [], fair: FAIR.fair })).toBe("合理价格：1 AAPLx ≈ 1.0033 AAPL");
    expect(["Micro", "Tight (±0.05%)", "Min (±10 ticks)"].map(zh.range)).toEqual(["Micro", "Tight（±0.05%）", "Min（±10 个 tick）"]);
    expect(zh.volume("2.4", "hot")).toBe("今日交易量是 7 天平均的 2.4×，因此今日手续费高于这个 7 天估算。");
  });

  it("words every Open / Calculate reason the pools pages can show; an unknown reason stays English", async () => {
    const { UNSUPPORTED_TOKEN_REASONS } = await import("@/lib/unified-pools/model");
    const { NOT_AVAILABLE_MESSAGE } = await import("@/lib/unified-positions/model");
    const zh = POOLS_COPY["zh-hans"].open.reason;
    for (const english of [NOT_AVAILABLE_MESSAGE, ...Object.values(UNSUPPORTED_TOKEN_REASONS)]) {
      expect(zh(english), english).toMatch(/[\u4e00-\u9fff]/);
      expect(chineseCopyViolations(zh(english))).toEqual([]);
      expect(POOLS_COPY.en.open.reason(english)).toBe(english);
    }
    expect(zh("Some new reason")).toBe("Some new reason");
  });

  it("English notes are the existing strings", () => {
    const en = POOLS_COPY.en.notes;
    expect(en.fair(FAIR)).toBe("1 AAPLx = 1.0038 shares. 1 AAPL = 1.0005 shares. Fair price: 1 AAPLx ≈ 1.0033 AAPL");
    expect(en.range("Tight (±0.05%)")).toBe("Tight (±0.05%)");
    expect(en.volume("2.4", "hot")).toBe("Today's volume is 2.4× the 7-day average, so today's fees run hot next to this 7-day estimate.");
    expect([en.missing(true), en.missing(false), en.dynamicFee]).toEqual(["Not enough recent trading data for a 7-day estimate.", "No 7-day estimate right now.", "Dynamic"]);
  });
});

describe("zh pools copy", () => {
  const en = strings(POOLS_COPY.en);
  const zh = strings(POOLS_COPY["zh-hans"]);

  it("has the same keys and argument counts as English", () => {
    const shape = (value: unknown): unknown => typeof value === "function" ? `fn${(value as () => void).length}`
      : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).map(([key, each]) => [key, shape(each)])) : typeof value;
    expect(shape(POOLS_COPY["zh-hans"])).toEqual(shape(POOLS_COPY.en));
    expect(zh).toHaveLength(en.length);
  });

  it("follows the copy rules and keeps every number and both disclaimers", () => {
    zh.forEach((text, index) => {
      expect(chineseCopyViolations(text), text).toEqual([]);
      expect(digits(text), `${en[index]} → ${text}`).toEqual(digits(en[index]!));
      expect(text.match(/不是预测/g)?.length ?? 0, text).toBe(en[index]!.match(/not a prediction/gi)?.length ?? 0);
      expect(text.match(/手续费不保证/g)?.length ?? 0, text).toBe(en[index]!.match(/Fees not guaranteed/g)?.length ?? 0);
    });
  });
});

describe("/zh-hans/pools (list)", () => {
  it("is indexable: zh metadata, self canonical and hreflang for both languages", async () => {
    const zh = await poolsListMetadata({ params: Promise.resolve({ locale: "zh-hans" }) });
    expect(zh.title).toBe(POOLS_COPY["zh-hans"].meta.title);
    expect(zh.alternates).toEqual({ canonical: "/zh-hans/pools", languages: { en: "/pools", "zh-Hans": "/zh-hans/pools", "x-default": "/pools" } });
    expect(zh).not.toHaveProperty("robots");
    const en = await poolsListMetadata({ params: Promise.resolve({ locale: "en" }) });
    expect(en.title).toBe("Liquidity pools on Solana, Robinhood Chain and Base");
    expect(en.alternates).toEqual({ ...zh.alternates, canonical: "/pools" });
  });

  it("renders the crawler table in Chinese with zh links, en-US numbers and a zh-Hans ItemList", () => {
    const html = renderToStaticMarkup(<PublicPoolsTable snapshot={snapshot} locale="zh-hans" />);
    for (const text of [POOLS_COPY["zh-hans"].heading, "费率档位", "24h 交易量", "7 天 APR", "打开流动性池", "教程", "估算方法"]) expect(html).toContain(text);
    expect(html).toContain('href="/zh-hans/pools/tsla-tslax"');
    expect(html).toContain('href="/zh-hans/learn"');
    expect(html).toContain('href="/zh-hans/docs/fee-apr"');
    expect(html).toContain("$50.0k");
    expect(html).not.toMatch(/>(Pool|Chain|Fee tier|Open pool|Learn)</);
    const json = publicPoolsItemListJsonLd(snapshot, "zh-hans")!;
    expect(json).toMatchObject({ inLanguage: "zh-Hans", url: "https://sofinancelab.xyz/zh-hans/pools", name: "流动性池" });
    expect(publicPoolsItemListJsonLd(snapshot)).not.toHaveProperty("inLanguage");
    expect(publicPoolDetailHrefs(snapshot, "zh-hans")[tsla.key]).toBe("/zh-hans/pools/tsla-tslax");
    expect(publicPoolDetailHrefs(snapshot)[tsla.key]).toBe("/pools/tsla-tslax");
  });

  it("renders the list table and open buttons in Chinese inside a zh tree, English otherwise", () => {
    const list = <PoolTable pools={[tsla]} apr={{}} actionFor={() => ({ kind: "link", href: "/app/open" })} sort={{ key: "apr7d", dir: "desc" }} />;
    const zh = renderZh(list);
    for (const text of ["流动性池", "估算 APR 7 天", "24h 交易量", "开仓", "在 TSLAx/TSLA 开仓"]) expect(zh).toContain(text);
    const en = renderToStaticMarkup(list);
    for (const text of ["Est. APR 7d", "24h vol", "Open position in TSLAx/TSLA"]) expect(en).toContain(text);
    expect(renderZh(<OpenButton action={{ kind: "link", href: "/app/open" }} label="TSLAx/TSLA" />)).toContain(">开仓<");
  });
});

describe("/zh-hans/pools/[slug] (noindex)", () => {
  beforeEach(() => {
    loadHomepagePoolsSnapshot.mockReset();
    loadHomepagePoolsSnapshot.mockResolvedValue(snapshot);
    vi.stubEnv("NEXT_PUBLIC_REOWN_PROJECT_ID", "test-reown-id");
  });

  it("is noindex,follow with a self canonical and no hreflang; the English page is unchanged", async () => {
    const zh = await generateMetadata(params("zh-hans"));
    expect(zh.robots).toEqual({ index: false, follow: true });
    expect(zh.alternates).toEqual({ canonical: "/zh-hans/pools/tsla-tslax" });
    expect(zh.openGraph).toMatchObject({ locale: "zh_CN" });
    expect(zh.openGraph).not.toHaveProperty("alternateLocale");
    expect(zh.title).toBe("Raydium CLMM 上的 TSLAx / TSLA 流动性池，25 bps（Solana）");
    const en = await generateMetadata(params("en"));
    expect(en).not.toHaveProperty("robots");
    expect(en.alternates).toEqual({ canonical: "/pools/tsla-tslax" });
    expect(en.openGraph).not.toHaveProperty("alternateLocale");
    expect(en.title).toBe("TSLAx / TSLA pool on Raydium CLMM, 25 bps (Solana)");
  });

  it("renders in Chinese with zh-Hans JSON-LD, zh links where covered and en-US numbers", async () => {
    nav.pathname = "/zh-hans/pools/tsla-tslax";
    const html = renderZh(await PublicPoolSlugPage(params("zh-hans")));
    const jsonLd = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)![1]!);
    const [page, breadcrumbs] = jsonLd["@graph"];
    expect(page).toMatchObject({ inLanguage: "zh-Hans", url: "https://sofinancelab.xyz/zh-hans/pools/tsla-tslax" });
    expect(breadcrumbs.itemListElement.map((item: { name: string }) => item.name)).toEqual(["首页", "流动性池", "Raydium CLMM 上的 TSLAx / TSLA 流动性池"]);
    expect(breadcrumbs.itemListElement[1].item).toBe("https://sofinancelab.xyz/zh-hans/pools");
    for (const text of ["流动性池信息", "交易对", "费率档位", "24h 交易量", "7 天 APR", "全部流动性池", "开仓", "Solana · Raydium CLMM · 费率档位 25 bps", POOLS_COPY["zh-hans"].apr.aprHelp]) {
      expect(html).toContain(text);
    }
    expect(html).toContain("$50.0k");
    expect(html).toContain("10.00%");
    expect(html).toContain('href="/zh-hans/pools"');
    expect(html).toContain('href="/zh-hans/learn"');
    for (const [, path] of html.matchAll(/href="\/zh-hans(\/[^"#?]*)/g)) expect(isCovered("zh-hans", path!), path).toBe(true);
    expect(html).not.toMatch(/>(Pool facts|All pools|Open position|Home)</);
    expect(html).toContain(`SoFinance · ${chromeMessages("zh-hans").footer.tagline}`); // zh footer
  });

  it("404s an unknown zh-hans slug instead of rendering a pool page", async () => {
    await expect(PublicPoolSlugPage(params("zh-hans", "nonexistent-slug-zz"))).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(generateMetadata(params("zh-hans", "nonexistent-slug-zz"))).resolves.toEqual({ title: "Pool not found" });
  });
});
