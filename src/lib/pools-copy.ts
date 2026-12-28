import type { Locale } from "@/i18n/config";
import { adaptiveFeeTierLabel } from "@/lib/pool-names";
import { cardRangeAprHelp, HIGHEST_RANGE_APR_7D_HELP, HOMEPAGE_APR_DOCS_LINK_LABEL } from "@/lib/apr-labels/copy";
import { basedOnDataDaysLabel, MIN_APR_DATA_DAYS } from "@/lib/min-data-days";
import { HIGHEST_RANGE_COLUMN_LABEL, HIGHEST_RANGE_HELP } from "@/lib/range-apr/copy";
import { volumeDivergenceSentence } from "@/lib/apr-labels/copy";
import { englishFairNote, type FairNoteParts } from "@/lib/fair-price";
import { unavailableReasonText } from "@/lib/range-apr/format";
import { APR7D_MISSING, APR7D_MISSING_DEGRADED } from "@/lib/unified-pools/apr7d";
import { CALCULATE_LABEL } from "@/lib/unified-pools/calculate-label";
import { LOW_TVL_LABEL, LOW_TVL_USD, NOT_SUPPORTED_LABEL, UNSUPPORTED_TOKEN_REASONS } from "@/lib/unified-pools/model";
import { NOT_AVAILABLE_MESSAGE } from "@/lib/unified-positions/model";

/**
 * Copy of the `/pools` list (page, crawler table, filter bar, cards and table) and the `/pools/[slug]` pages, per
 * locale. The English entries are the existing constants, so English output is unchanged. Plain TS rather than a
 * catalog because most strings take a pair label or a number; numbers stay en-US (`formatPoolUsd`, `formatAprPct`).
 *
 * `notes` words the per-pool notes the pool data carries as values: the fair-price/multiplier note, the range chip,
 * the volume note and the APR "missing" reasons. Issuer names stay as the issuers write them.
 */
export type PoolsCopy = {
  meta: { title: string; description: string };
  h1: string;
  /** The `/pools` subline and the crawler-table heading. */
  heading: string;
  /** Breadcrumb / "All pools" target name on `/pools/[slug]`. */
  listName: string;
  intro: string;
  walletConnectedBanner: string;
  walletConnectedLoading: string;
  walletConnectedHasPositions: string;
  walletConnectedCompoundAll: string;
  walletConnectedAddLiquidity: string;
  walletConnectedDismiss: string;
  learn: string;
  docsLink: string;
  unavailable: string;
  table: { pool: string; chain: string; dex: string; feeTier: string; tvl: string; volume24h: string; apr: string; link: string; openPool: string };
  toolbar: {
    listHeading: string; chain: string; protocol: string; minTvl: string; tvlAny: string; tvlAtLeast: (amount: string) => string;
    tvlCustom: string; tvlCustomSr: string; duplicatesTitle: string; showingDuplicates: string; showDuplicates: (count: number) => string;
    sortBy: string; view: string; cards: string; list: string; viewTitle: (label: string) => string; refresh: string;
    searchLabel: string; searchPlaceholder: string; loading: string; noMatch: string; shown: (count: number) => string;
    chainLabels: Record<"solana" | "robinhood" | "base", string>;
  };
  columns: { name: string; chain: string; protocol: string; apr7d: string; apr7dShort: string; tvl: string; volume: string; about: (label: string) => string; open: string };
  apr: {
    short: string; rangeLabel: (range: string) => string; basedOnDays: (days: number) => string; aprHelp: string; cardHelp: (days: number) => string;
    lowConfidence: string; aboutCard: string; tooNew: string; tooNewTitle: string; tooNewNote: string; delayed: string;
    lowTvl: string; lowTvlTitle: string; highestRange: string; highestRangeHelp: string; aboutHighestRange: string;
    poolFee7d: string; poolFee24h: string; poolFeeHelp: string;
  };
  card: { tvl: string; volume: string; fee: string; calculate: string; calculateFor: (label: string) => string; externalPool: (address: string) => string;
    /** An adaptive-fee pool's tier ("4 bps") as its base fee. */
    adaptiveFeeTier: (tier: string) => string;
    liveAdaptiveFeeTier: (tier: string) => string;
    delayedAdaptiveFeeTier: (tier: string) => string };
  open: {
    open: string; openPosition: string; openPositionIn: (label: string) => string; whyDisabled: (label: string) => string;
    notSupported: string; whyUnsupported: (label: string) => string;
    /** A disabled / unsupported Open reason (an English value from the descriptors or token checks), worded per locale. */
    reason: (english: string) => string;
  };
  notes: {
    /** Fair-price note from `scaledUiFairNoteParts` (numbers already formatted). */
    fair: (parts: FairNoteParts) => string;
    /** Range chip / "Best" label, from the English preset label (preset names stay English, glossary). */
    range: (label: string) => string;
    volume: (ratioText: string, direction: "hot" | "cold") => string;
    missing: (degraded: boolean) => string;
    degradedData: string;
    /** Fee cell for a pool without a fixed fee tier (Uniswap v4 dynamic fee). */
    dynamicFee: string;
  };
  detail: {
    home: string; title: (pair: string, dex: string) => string; subline: (chain: string, dex: string, feeTier: string) => string;
    metaTitle: (title: string, chain: string, feeTier: string | null) => string; metaDescription: (pair: string, dex: string, chain: string, curated: boolean) => string;
    facts: string; pair: string; tokens: string; chain: string; dex: string; feeTier: string; tvl: string; volume24h: string; apr: string; multiplier: string; allPools: string;
    loading: string;
  };
  /** In-page range + fee-estimate preview on `/pools/[slug]`, opened by Calculate, no wallet required. */
  preview: {
    hint: string;
    connectWallet: string;
    amountUsd: string;
    close: string;
    dialog: (pair: string) => string;
  };
};

/** zh for the English Open reasons; an unknown reason stays English rather than disappearing. */
const ZH_OPEN_REASONS: Readonly<Record<string, string>> = {
  [NOT_AVAILABLE_MESSAGE]: "此流动性池暂不支持",
  [UNSUPPORTED_TOKEN_REASONS.scaledUi]: "该代币使用余额乘数，我们暂不支持。",
  [UNSUPPORTED_TOKEN_REASONS.transferHook]: "该代币在每次转账时都会运行额外检查，我们暂不支持。",
  [UNSUPPORTED_TOKEN_REASONS.other]: "该代币使用了我们暂不支持的设置。",
};

const EN: PoolsCopy = {
  meta: {
    title: "Liquidity pools on Solana, Robinhood Chain and Base",
    description: "Live liquidity pools on Solana, Robinhood Chain and Base, with fee tier, TVL and 24h volume.",
  },
  h1: "Pools",
  heading: "Liquidity pools on Solana, Robinhood Chain and Base",
  listName: "Liquidity pools",
  intro: `Raydium CLMM, Meteora DLMM, Orca and Byreal on Solana, Uniswap v4 on Robinhood Chain, and Aerodrome, Uniswap v3 and Uniswap v4 on Base. ${HIGHEST_RANGE_APR_7D_HELP}`,
  walletConnectedBanner: "Wallet connected — pick a pool below to preview a deposit.",
  walletConnectedLoading: "Wallet connected — checking your positions…",
  walletConnectedHasPositions: "Wallet connected — compound fees or add liquidity to a position you already hold.",
  walletConnectedCompoundAll: "Compound all",
  walletConnectedAddLiquidity: "Add liquidity",
  walletConnectedDismiss: "Dismiss",
  learn: "Learn",
  docsLink: HOMEPAGE_APR_DOCS_LINK_LABEL,
  unavailable: "The live list is temporarily unavailable. The interactive list below loads when JavaScript is on.",
  table: { pool: "Pool", chain: "Chain", dex: "DEX", feeTier: "Fee tier", tvl: "TVL", volume24h: "24h volume", apr: "7d APR", link: "Link", openPool: "Open pool" },
  toolbar: {
    listHeading: "Pool list", chain: "Chain", protocol: "Protocol", minTvl: "Min TVL", tvlAny: "TVL", tvlAtLeast: (amount) => `TVL ≥ ${amount}`,
    tvlCustom: "Custom TVL…", tvlCustomSr: "Custom minimum TVL in USD",
    duplicatesTitle: "When one protocol on one chain has several pools for the same two tokens, only the one with the highest estimated 7-day APR is shown.",
    showingDuplicates: "Showing duplicates", showDuplicates: (count) => `Show duplicates (${count})`,
    sortBy: "Sort by", view: "View", cards: "Cards", list: "List", viewTitle: (label) => `${label} view`, refresh: "Refresh",
    searchLabel: "Search token", searchPlaceholder: "Search tokens, e.g. SPCX or Tesla", loading: "Loading pools…",
    noMatch: "No pools match these filters.", shown: (count) => `${count} pools shown`,
    chainLabels: { solana: "Solana", robinhood: "Robinhood Chain", base: "Base" },
  },
  columns: { name: "Pool", chain: "Chain", protocol: "Protocol", apr7d: "Est. APR · 7d", apr7dShort: "Est. APR 7d", tvl: "TVL", volume: "24h vol", about: (label) => `About ${label}`, open: "Preview & Open" },
  apr: {
    short: "Est. APR · 7d",
    rangeLabel: (range) => `${range}-range APR`,
    basedOnDays: basedOnDataDaysLabel,
    aprHelp: HIGHEST_RANGE_APR_7D_HELP,
    cardHelp: cardRangeAprHelp,
    lowConfidence: " Low confidence for this pool: thin or patchy recent trading.",
    aboutCard: "About Est. highest range APR",
    tooNew: "Too new",
    tooNewTitle: "Too new. An APR shows once it has 1 complete day of data.",
    tooNewNote: `Too new for an APR: it shows once the pool has ${MIN_APR_DATA_DAYS} complete day of data.`,
    delayed: "Data delayed",
    lowTvl: LOW_TVL_LABEL,
    lowTvlTitle: `Under $${LOW_TVL_USD / 1_000}k in the pool: a few trades can move this APR a lot, so it ranks below bigger pools.`,
    highestRange: HIGHEST_RANGE_COLUMN_LABEL,
    highestRangeHelp: HIGHEST_RANGE_HELP,
    aboutHighestRange: "About Highest range",
    poolFee7d: "Pool fee APR · 7d",
    poolFee24h: "Pool fee APR · 24h",
    poolFeeHelp: "Whole-pool fee APR from saved volume, TVL and the pool fee. Not a prediction. Fees not guaranteed.",
  },
  card: { tvl: "TVL", volume: "24h vol", fee: "Fee", calculate: CALCULATE_LABEL, calculateFor: (label) => `${CALCULATE_LABEL} for ${label}`, externalPool: (address) => `Open pool ${address} on Raydium`,
    adaptiveFeeTier: adaptiveFeeTierLabel,
    liveAdaptiveFeeTier: (tier) => `${tier} live (adaptive)`,
    delayedAdaptiveFeeTier: (tier) => `${tier} delayed (adaptive)` },
  open: {
    open: "Preview & Open", openPosition: "Open position", openPositionIn: (label) => `Open position in ${label}`,
    whyDisabled: (label) => `Why ${label} cannot be opened here`, notSupported: NOT_SUPPORTED_LABEL, whyUnsupported: (label) => `Why ${label} is not supported yet`, reason: (english) => english,
  },
  notes: {
    fair: englishFairNote,
    range: (label) => label,
    volume: volumeDivergenceSentence,
    missing: (degraded) => (degraded ? APR7D_MISSING_DEGRADED : APR7D_MISSING),
    degradedData: unavailableReasonText("degraded-data"),
    dynamicFee: "Dynamic",
  },
  detail: {
    home: "Home",
    title: (pair, dex) => `${pair} pool on ${dex}`,
    subline: (chain, dex, feeTier) => `${chain} · ${dex} · ${feeTier} fee tier`,
    metaTitle: (title, chain, feeTier) => feeTier ? `${title}, ${feeTier} (${chain})` : `${title} (${chain})`,
    metaDescription: (pair, dex, chain, curated) => curated
      ? `${pair} liquidity pool on ${dex} (${chain}): TVL, 24h volume and an estimated 7-day fee APR. Not a prediction. Fee income can vary.`
      : `${pair} same-stock pool on ${dex} (${chain}): TVL, 24h volume and an estimated 7-day fee APR. Not a prediction. Fees not guaranteed.`,
    facts: "Pool facts", pair: "Pair", tokens: "Tokens", chain: "Chain", dex: "DEX", feeTier: "Fee tier", tvl: "TVL", volume24h: "24h volume", apr: "7d APR",
    multiplier: "Share multiplier", allPools: "All pools", loading: "Loading pool data…",
  },
  preview: {
    hint: "Preview the range and fee estimate first. You only need a wallet to open.",
    connectWallet: "Connect wallet",
    amountUsd: "Amount (USD)",
    close: "Close",
    dialog: (pair) => `Fee estimate for ${pair}`,
  },
};

const ZH_HANS: PoolsCopy = {
  meta: {
    title: "Solana、Robinhood Chain 与 Base 上的流动性池",
    description: "Solana、Robinhood Chain 与 Base 上的实时流动性池，含费率档位、TVL 和 24h 交易量。",
  },
  h1: "流动性池",
  heading: "Solana、Robinhood Chain 与 Base 上的流动性池",
  listName: "流动性池",
  intro: "Solana 上的 Raydium CLMM、Meteora DLMM、Orca 和 Byreal，Robinhood Chain 上的 Uniswap v4，以及 Base 上的 Aerodrome、Uniswap v3 和 Uniswap v4。根据过去 7 天的平均交易量和 LP 净手续费估算，按在最佳区间存入 $1,000 计算。不是预测。手续费不保证。",
  walletConnectedBanner: "钱包已连接 — 请在下方选择一个流动性池以预览存入。",
  walletConnectedLoading: "钱包已连接 — 正在查看你的仓位…",
  walletConnectedHasPositions: "钱包已连接 — 可对已有仓位复投手续费或追加流动性。",
  walletConnectedCompoundAll: "全部复投",
  walletConnectedAddLiquidity: "追加流动性",
  walletConnectedDismiss: "关闭",
  learn: "教程",
  docsLink: "估算方法",
  unavailable: "实时列表暂时无法加载。开启 JavaScript 后，下方的交互式列表会加载。",
  table: { pool: "流动性池", chain: "链", dex: "DEX", feeTier: "费率档位", tvl: "TVL", volume24h: "24h 交易量", apr: "7 天 APR", link: "链接", openPool: "打开流动性池" },
  toolbar: {
    listHeading: "流动性池列表", chain: "链", protocol: "协议", minTvl: "最低 TVL", tvlAny: "TVL", tvlAtLeast: (amount) => `TVL ≥ ${amount}`,
    tvlCustom: "自定义 TVL…", tvlCustomSr: "自定义最低 TVL（美元）",
    duplicatesTitle: "当同一条链上的同一协议有多个由相同两种代币组成的池子时，只显示估算 7 天 APR 最高的那一个。",
    showingDuplicates: "正在显示重复池", showDuplicates: (count) => `显示重复池（${count}）`,
    sortBy: "排序方式", view: "视图", cards: "卡片", list: "列表", viewTitle: (label) => `${label}视图`, refresh: "刷新",
    searchLabel: "搜索代币", searchPlaceholder: "搜索代币，例如 SPCX 或 Tesla", loading: "正在加载流动性池…",
    noMatch: "没有符合这些筛选条件的流动性池。", shown: (count) => `显示 ${count} 个流动性池`,
    chainLabels: { solana: "Solana", robinhood: "Robinhood Chain", base: "Base" },
  },
  columns: { name: "流动性池", chain: "链", protocol: "协议", apr7d: "估算 APR · 7 天", apr7dShort: "估算 APR 7 天", tvl: "TVL", volume: "24h 交易量", about: (label) => `关于${label}`, open: "预览并开仓" },
  apr: {
    short: "估算 APR · 7 天",
    rangeLabel: (range) => `${range} 区间 APR`,
    basedOnDays: (days) => `基于 ${days} 天的数据`,
    aprHelp: "根据过去 7 天的平均交易量和 LP 净手续费估算，按在最佳区间存入 $1,000 计算。不是预测。手续费不保证。",
    cardHelp: (days) => days >= 1 && days < 7
      ? `根据平均交易量和 LP 净手续费估算，基于 ${days} 天的数据，按在此区间存入 $1,000 计算。不是预测。手续费不保证。`
      : "根据过去 7 天的平均交易量和 LP 净手续费估算，按在此区间存入 $1,000 计算。不是预测。手续费不保证。",
    lowConfidence: " 此池可信度较低：近期交易稀少或不连续。",
    aboutCard: "关于估算最高区间 APR",
    tooNew: "太新",
    tooNewTitle: "太新。有 1 个完整日的数据后才会显示 APR。",
    tooNewNote: `太新，暂无 APR：池子有 ${MIN_APR_DATA_DAYS} 个完整日的数据后才会显示。`,
    delayed: "数据延迟",
    lowTvl: "低 TVL",
    lowTvlTitle: `池内资金不足 $${LOW_TVL_USD / 1_000}k：几笔交易就可能大幅改变这个 APR，所以它排在更大的池子之后。`,
    highestRange: "最高区间",
    highestRangeHelp: "在这个池子的候选区间（Micro、Tight、Standard 或 Wide）中，根据本次估算所用天数的数据，估算手续费 APR 最高的区间；并列时取更宽的区间。APR 越高，通常意味着超出区间的风险越高。",
    aboutHighestRange: "关于最高区间",
    poolFee7d: "池手续费 APR · 7 天",
    poolFee24h: "池手续费 APR · 24 小时",
    poolFeeHelp: "按已保存的交易量、TVL 和池手续费计算的全池手续费 APR。不是预测。手续费不保证。",
  },
  card: { tvl: "TVL", volume: "24h 交易量", fee: "费率", calculate: "计算", calculateFor: (label) => `计算 ${label}`, externalPool: (address) => `在 Raydium 上打开流动性池 ${address}`,
    adaptiveFeeTier: (tier) => `${tier} 基础费率（动态）`,
    liveAdaptiveFeeTier: (tier) => `${tier} 实时（动态）`,
    delayedAdaptiveFeeTier: (tier) => `${tier} 延迟（动态）` },
  open: {
    open: "预览并开仓", openPosition: "开仓", openPositionIn: (label) => `在 ${label} 开仓`,
    whyDisabled: (label) => `为什么无法在此为 ${label} 开仓`, notSupported: "暂不支持", whyUnsupported: (label) => `为什么暂不支持 ${label}`,
    reason: (english) => ZH_OPEN_REASONS[english] ?? english,
  },
  notes: {
    fair: ({ shares, fair }) => [...shares.map((line) => `1 ${line.symbol} = ${line.multiplier} 股`), `合理价格：1 ${fair.first} ≈ ${fair.amount} ${fair.second}`].join("。"),
    // "Tight (±0.05%)" → "Tight（±0.05%）", "Min (±10 ticks)" → "Min（±10 个 tick）"; the preset names stay English (glossary).
    range: (label) => label.replace(/±(\d+) ticks/, "±$1 个 tick").replace(/\s*\((.*)\)\s*$/, "（$1）"),
    volume: (ratioText, direction) => `今日交易量是 7 天平均的 ${ratioText}×，因此今日手续费${direction === "hot" ? "高于" : "低于"}这个 7 天估算。`,
    missing: (degraded) => (degraded ? "近期交易数据不足，无法给出 7 天估算。" : "目前没有 7 天估算。"),
    degradedData: "近期价格历史暂时不可用，因此不显示估算。请稍后再试",
    dynamicFee: "动态",
  },
  detail: {
    home: "首页",
    title: (pair, dex) => `${dex} 上的 ${pair} 流动性池`,
    subline: (chain, dex, feeTier) => `${chain} · ${dex} · 费率档位 ${feeTier}`,
    metaTitle: (title, chain, feeTier) => feeTier ? `${title}，${feeTier}（${chain}）` : `${title}（${chain}）`,
    metaDescription: (pair, dex, chain, curated) => curated
      ? `${dex}（${chain}）上的 ${pair} 流动性池：TVL、24h 交易量和估算的 7 天手续费 APR。不是预测。手续费收入会变化。`
      : `${dex}（${chain}）上的 ${pair} 同股票池：TVL、24h 交易量和估算的 7 天手续费 APR。不是预测。手续费不保证。`,
    facts: "流动性池信息", pair: "交易对", tokens: "代币", chain: "链", dex: "DEX", feeTier: "费率档位", tvl: "TVL", volume24h: "24h 交易量", apr: "7 天 APR",
    multiplier: "股份乘数", allPools: "全部流动性池", loading: "正在加载流动性池数据…",
  },
  preview: {
    hint: "可以先看区间和手续费估算，开仓时才需要连接钱包。",
    connectWallet: "连接钱包",
    amountUsd: "金额（美元）",
    close: "关闭",
    dialog: (pair) => `${pair} 的手续费估算`,
  },
};

export const POOLS_COPY: Readonly<Record<Locale, PoolsCopy>> = { en: EN, "zh-hans": ZH_HANS };

export function poolsCopy(locale: Locale): PoolsCopy {
  return POOLS_COPY[locale];
}
