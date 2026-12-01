import { DEFAULT_LOCALE, type Locale } from "@/i18n/config";
import { localizedHref } from "@/i18n/links";
import { DOCS_PAGES, type DocsPage, type DocsSlug } from "@/lib/docs-nav";
import { GUIDE_PAGES } from "@/lib/guides";
import { GUIDE_ROUTES } from "@/lib/public-urls";

/**
 * Simplified Chinese docs nav and page heroes (B2). `/docs/fees` is not translated until #549 is decided: the zh nav
 * links its English page and marks it （英文）. Client-safe (the docs sidebar imports it), so no guide bodies here:
 * the zh guide labels are repeated and zh-hans-content.test checks them against guides-zh-hans.ts.
 */
type DocsCopy = { readonly [K in "label" | "title" | "description" | "metaTitle" | "metaDescription"]: string };

export const ZH_HANS_DOCS_PAGES: Readonly<Partial<Record<DocsSlug, DocsCopy>>> = {
  "getting-started": {
    label: "入门",
    title: "入门",
    description: "谁持有你的资金、如何验证交易，以及如何开设你的第一个仓位。",
    metaTitle: "文档：同股票 LP 入门",
    metaDescription: "从这里开始：谁持有你的资金、如何在区块浏览器上验证交易，以及如何用一次签名开设第一个同股票流动性仓位。",
  },
  "fee-apr": {
    label: "手续费 APR",
    title: "手续费 APR",
    description: "交易手续费从哪里来，以及 7 天手续费 APR 估算如何计算。",
    metaTitle: "手续费 APR 估算：LP 交易手续费如何估算",
    metaDescription: "流动性提供者的交易手续费从哪里来，SoFinance 如何计算 7 天手续费 APR 估算，以及为什么估算不是承诺的回报。",
  },
  risks: {
    label: "风险说明",
    title: "风险说明",
    description: "你可能亏损的方式，以及 SoFinance 无法控制的风险。",
    metaTitle: "用代币化股票提供流动性的风险",
    metaDescription: "LP 仓位可能亏损的方式：价格变动、超出区间、无常损失、智能合约与网络风险。",
  },
  withdraw: {
    label: "随时提取",
    title: "随时提取",
    description: "提取如何进行、你会收到什么，以及不通过 SoFinance 管理仓位。",
    metaTitle: "随时提取：退出 LP 仓位",
    metaDescription: "提取如何进行、可以收到什么、一步或两步退出，以及如何不通过 SoFinance、直接在 DEX 上管理你的仓位 NFT。",
  },
  security: {
    label: "安全与非托管",
    title: "安全与非托管",
    description: "每笔交易都由你的钱包签名。仓位始终是标准的 Raydium CLMM NFT。",
    metaTitle: "安全与自托管",
    metaDescription: "SoFinance 从不持有你的密钥或资金：每笔交易都由你的钱包签名，仓位始终是可验证、可转移的标准仓位 NFT。",
  },
};

/** Docs pages that are not translated yet: linked to their English page from zh docs. */
const ZH_HANS_DOCS_ENGLISH_LABELS: Readonly<Partial<Record<DocsSlug, string>>> = { fees: "手续费（英文）" };

/** zh labels of the translated guides (guides-zh-hans.ts); other guides keep their English label, marked （英文）. */
export const ZH_HANS_GUIDE_LABELS: Readonly<Record<string, string>> = {
  "/learn/what-is-a-same-stock-lp-pool": "什么是同股票 LP 池？",
  "/learn/how-to-open-an-lp-position": "如何开设 LP 仓位",
  "/learn/impermanent-loss-on-same-stock-pools": "同股票池的无常损失",
  "/use-cases/tsla-same-stock-lp": "TSLA 同股票 LP",
  "/use-cases/spcx-same-stock-lp": "SPCX 同股票 LP",
};

/** English-only guides in the docs sidebar, labelled as on the zh /learn index. */
const ZH_HANS_GUIDE_ENGLISH_LABELS: Readonly<Record<string, string>> = {
  [GUIDE_ROUTES.fees]: "定价（英文）",
};

/** `path` is the locale-free docs path (for the active pill); `href` is where the link goes in `locale`. */
export type DocsNavEntry = { slug: DocsSlug; path: string; href: string; label: string };

/** The docs page's hero and metadata copy in `locale`: English when the page is not translated. */
export function docsPageCopy(page: DocsPage, locale: Locale): DocsCopy {
  return (locale === DEFAULT_LOCALE ? undefined : ZH_HANS_DOCS_PAGES[page.slug]) ?? page;
}

/** Sidebar and prev/next entries: the zh page when translated, else the English page with a （英文） label. */
export function docsNav(locale: Locale): DocsNavEntry[] {
  return DOCS_PAGES.map((page) => {
    if (locale === DEFAULT_LOCALE) return { slug: page.slug, path: page.href, href: page.href, label: page.label };
    const own = ZH_HANS_DOCS_PAGES[page.slug];
    return {
      slug: page.slug,
      path: page.href,
      href: localizedHref(page.href, locale),
      label: own?.label ?? ZH_HANS_DOCS_ENGLISH_LABELS[page.slug] ?? `${page.label}（英文）`,
    };
  });
}

export function guidesNav(locale: Locale): { href: string; label: string }[] {
  return GUIDE_PAGES.map((page) => {
    if (locale === DEFAULT_LOCALE) return { href: page.path, label: page.label };
    const own = ZH_HANS_GUIDE_LABELS[page.path];
    return { href: localizedHref(page.path, locale), label: own ?? ZH_HANS_GUIDE_ENGLISH_LABELS[page.path] ?? `${page.label}（英文）` };
  });
}
