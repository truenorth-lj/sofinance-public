import type { Locale } from "@/i18n/config";
import type { PoolChain } from "@/lib/unified-pools/model";
import type { SnapshotSourceTime } from "@/lib/snapshot-updated";
import { utcMinuteLabel } from "@/lib/snapshot-updated";
import { aprWindowAvgLabel } from "@/lib/lp-plan-best-apr";
import { DOCS_ROUTES, GUIDE_ROUTES } from "@/lib/public-urls";

/**
 * Copy of the public homepage (`/` and `/zh-hans`), per locale. English entries are the existing constants, so
 * English output is unchanged except for the header language switcher (coverage once `/` is listed). Plain TS rather
 * than a catalog because several strings take a symbol or a count; numbers stay en-US.
 *
 * The zh homepage omits the English trust-strip fee line ("Zero performance fee") per LJ
 * (11/30–12/1): 「手續費不用額外寫」, so this PR does not invent fee copy or wait on #549.
 *
 * Not here (still English until C1, the `/app` PR): the Buy modal opened from the stock cards.
 */
export type HomepageTrustItem = { id: "custody" | "fee" | "chains"; text: string; href: string };

export type HomepageCopy = {
  meta: { title: string; description: string };
  jsonLd: { websiteDescription: string; offerDescription: string | null };
  hero: {
    h1: string;
    h1Lead: string;
    h1Emphasis: string;
    subline: string;
    seePools: string;
    howItWorks: string;
    trust: readonly HomepageTrustItem[];
  };
  estimator: {
    title: string;
    risk: string;
    unavailable: string;
    pool: string;
    amountIn: (unit: string) => string;
    enterAmount: (symbol: string) => string;
    perDay: string;
    perWeek: string;
    loading: string;
    windowAvg: (window: { windowDays: number; sampleDays: number; coversAllData?: boolean }) => string;
    feeAprLabel: (window: string) => string;
  };
  topPools: {
    title: string;
    subtitle: string;
    seeAll: (count: number) => string;
    loading: string;
    tryAgain: string;
    empty: string;
    footnoteExtra: string;
    risks: string;
    loadError: string;
    rhcLoadError: string;
  };
  updated: { prefix: string; delayed: string };
  stocks: {
    gainersTitle: string;
    gainersSubtitle: string;
    stocksTitle: string;
    stocksSubtitle: string;
    pill24h: string;
    pillMcap: string;
    loading: string;
    empty: string;
    notice: string;
    noticeSnapshot: (snapshot: string) => string;
    buySr: (company: string) => string;
  };
};

const CHAIN_NAMES: Readonly<Record<PoolChain, string>> = { solana: "Solana", robinhood: "Robinhood Chain", base: "Base" };

const EN: HomepageCopy = {
  meta: {
    title: "SoFinance: collect trading fees on your tokenized stocks",
    description:
      "Pair two tokens of the same stock, like SPCX/SPCXx, and collect trading fees while price stays in your range. Compare Tight, Standard and Wide ranges. Self-custodial.",
  },
  jsonLd: {
    websiteDescription:
      "Self-custodial tool for providing liquidity to same-stock pools of tokenized stocks and collecting trading fees, on Solana and Robinhood Chain.",
    offerDescription: "Zero performance fee. Self-custodial.",
  },
  hero: {
    h1: "Hold the stock. Collect the fees.",
    h1Lead: "Hold the stock. ",
    h1Emphasis: "Collect the fees.",
    subline:
      "Put two tokens of the same stock, like TSLAx and TSLA, in one pool. Traders swap between them, and you collect a share of the swap fees.",
    seePools: "See pools",
    howItWorks: "How it works",
    trust: [
      { id: "custody", text: "Self-custodial: we never hold your keys", href: DOCS_ROUTES.security },
      { id: "fee", text: "Zero performance fee", href: GUIDE_ROUTES.fees },
      { id: "chains", text: "Solana + Robinhood Chain", href: DOCS_ROUTES.home },
    ],
  },
  estimator: {
    title: "Estimated fees collected",
    risk: "Assumes price stays in range. Not a prediction. Fees not guaranteed.",
    unavailable: "Estimate unavailable right now",
    pool: "Pool",
    amountIn: (unit) => `Amount in ${unit}`,
    enterAmount: (symbol) => `Enter an amount in ${symbol} to see the estimate.`,
    perDay: "Per day",
    perWeek: "Per week",
    loading: "Reading this pool's past fees…",
    windowAvg: (window) => aprWindowAvgLabel(window),
    feeAprLabel: (window) => `Est. fee APR · ${window}`,
  },
  topPools: {
    title: "Top pools",
    subtitle: "Pools over $5k TVL, ranked by 7d estimated APR.",
    seeAll: (count) => (count === 1 ? "See all 1 pool →" : `See all ${count} pools →`),
    loading: "Loading pool data…",
    tryAgain: "Try again",
    empty: "No pools to show right now.",
    footnoteExtra: "Not LP return; ignores IL and rewards. A position out of its range collects no fees.",
    risks: "Risks",
    loadError: "Failed to load pools",
    rhcLoadError: "Failed to load Robinhood Chain pools",
  },
  updated: { prefix: "Updated", delayed: " · Data delayed" },
  stocks: {
    gainersTitle: "Top Gainers",
    gainersSubtitle: "Best 24h price performance.",
    stocksTitle: "Top Stocks",
    stocksSubtitle: "Largest by Solana onchain market cap.",
    pill24h: "24h",
    pillMcap: "Mkt cap",
    loading: "Loading stock data…",
    empty: "No stock token meets the liquidity and volume filters right now.",
    notice: "Not available to US persons or restricted regions. Tokens are issued by third parties.",
    noticeSnapshot: (snapshot) => ` Stock data: Jupiter, snapshot ${snapshot}.`,
    buySr: (company) => `: buy ${company} with USDC`,
  },
};

const ZH_HANS: HomepageCopy = {
  meta: {
    title: "SoFinance：在代币化股票上收取交易手续费",
    description:
      "把同一股票的两种代币（例如 SPCX/SPCXx）放进同一个流动性池，在价格处于你的区间内时收取交易手续费。可比较 Tight、Standard 和 Wide 区间。自托管。",
  },
  jsonLd: {
    websiteDescription:
      "在 Solana 和 Robinhood Chain 上，为代币化股票的同股票池提供流动性并收取交易手续费的自托管工具。",
    // Omitted: do not invent zh fee copy or translate the 0.10% offer line (LJ: 手续费不用额外写).
    offerDescription: null,
  },
  hero: {
    h1: "持有股票。收取手续费。",
    h1Lead: "持有股票。",
    h1Emphasis: "收取手续费。",
    subline:
      "把同一股票的两种代币（例如 TSLAx 和 TSLA）放进同一个流动性池。交易者在两者之间兑换，你收取一部分交易手续费。",
    seePools: "查看流动性池",
    howItWorks: "运作方式",
    trust: [
      { id: "custody", text: "自托管：我们从不持有你的密钥", href: DOCS_ROUTES.security },
      { id: "chains", text: "Solana + Robinhood Chain", href: DOCS_ROUTES.home },
    ],
  },
  estimator: {
    title: "估算可收取的手续费",
    risk: "假设价格留在区间内。不是预测。手续费不保证。",
    unavailable: "暂时无法估算",
    pool: "流动性池",
    amountIn: (unit) => `金额（${unit}）`,
    enterAmount: (symbol) => `输入以 ${symbol} 计的金额以查看估算。`,
    perDay: "每日",
    perWeek: "每周",
    loading: "正在读取该池的历史手续费…",
    windowAvg: (window) => {
      const days = window.sampleDays >= window.windowDays ? window.windowDays : window.sampleDays;
      const base = `${days} 日平均`;
      if (window.sampleDays >= window.windowDays) return base;
      return window.coversAllData === false ? `${base}（已跳过缺日）` : `${base}（迄今全部数据）`;
    },
    feeAprLabel: (window) => `估算手续费 APR · ${window}`,
  },
  topPools: {
    title: "热门流动性池",
    subtitle: "仅显示 TVL 超过 $5k 的流动性池，按 7 日估算 APR 排序。",
    seeAll: (count) => (count === 1 ? "查看全部 1 个流动性池 →" : `查看全部 ${count} 个流动性池 →`),
    loading: "正在加载流动性池数据…",
    tryAgain: "重试",
    empty: "目前没有可显示的流动性池。",
    footnoteExtra: "不是仓位的完整结果；未计入无常损失和奖励。仓位超出区间时不收取手续费。",
    risks: "风险",
    loadError: "无法加载流动性池",
    rhcLoadError: "无法加载 Robinhood Chain 流动性池",
  },
  updated: { prefix: "更新于", delayed: " · 数据延迟" },
  stocks: {
    gainersTitle: "涨幅前列",
    gainersSubtitle: "过去 24 小时价格表现最好。",
    stocksTitle: "市值前列",
    stocksSubtitle: "按 Solana 链上市值从大到小排列。",
    pill24h: "24h",
    pillMcap: "市值",
    loading: "正在加载股票数据…",
    empty: "目前没有股票代币满足流动性和交易量筛选条件。",
    notice: "不向美国人士或受限地区提供。代币由第三方发行。",
    noticeSnapshot: (snapshot) => ` 股票数据来源：Jupiter，快照 ${snapshot}。`,
    buySr: (company) => `：用 USDC 购买 ${company}`,
  },
};

export const HOMEPAGE_COPY: Readonly<Record<Locale, HomepageCopy>> = { en: EN, "zh-hans": ZH_HANS };

export function homepageCopy(locale: Locale): HomepageCopy {
  return HOMEPAGE_COPY[locale];
}

/** "Updated 2026-10-30 11:02 UTC" (English bit-identical to the previous `updatedLabel`). */
export function formatUpdatedLabel(sources: readonly SnapshotSourceTime[], locale: Locale): string | null {
  const copy = homepageCopy(locale).updated;
  const times = sources
    .map((source) => ({ ...source, label: utcMinuteLabel(source.fetchedAt) }))
    .filter((source): source is SnapshotSourceTime & { label: string } => source.label !== null);
  if (!times.length) return null;
  const delayed = times.some((source) => source.stale) ? copy.delayed : "";
  if (new Set(times.map((source) => source.label)).size === 1) return `${copy.prefix} ${times[0]!.label}${delayed}`;
  return `${copy.prefix} ${times.map((source) => `${source.label} (${CHAIN_NAMES[source.chain]})`).join(" · ")}${delayed}`;
}
