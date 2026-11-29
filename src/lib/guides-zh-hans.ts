import { DOCS_ROUTES, GUIDE_ROUTES } from "@/lib/public-urls";
import { guideBySlug, type GuideBlock, type GuidePage } from "@/lib/guides";

/**
 * Simplified Chinese guides (B1): 1:1 translations of three `/learn/*` pages, served at `/zh-hans/learn/*`.
 *
 * Same slug, path and `qas[].id` order as the English page; `sourceUpdated` is the English `updated` this copy was
 * translated from, so guides-zh-hans.test fails when the English page changes and the translation has not caught up.
 * Copy rules (glossary.md): 收取交易手续费, never 赚/收益; 手续费不保证 is the one allowed 保证; numbers, tickers and
 * product names exactly as in English. `related` links only to translated pages, (the risks page is translated since B2).
 */
export type ZhHansGuide = GuidePage & { locale: "zh-hans"; sourceSlug: string; sourceUpdated: string };

const p = (text: string): GuideBlock => ({ kind: "p", text });
const ul = (...items: string[]): GuideBlock => ({ kind: "ul", items });
const ol = (...items: string[]): GuideBlock => ({ kind: "ol", items });

const RISKS_LINK = { href: DOCS_ROUTES.risks, label: "风险说明" } as const;

const PRESETS_LINE =
  "SoFinance 会根据你输入的金额，用最近 7 天的手续费数据为 4 种区间预设（Micro、Tight、Standard 和 Wide）评分，并突出显示估算手续费 APR 最高的一种；你也可以选择其他预设，或输入自定义区间。";

const NO_REBALANCE_LINE =
  "SoFinance 不会自动再平衡：如果池子价格离开你的区间，仓位将不再收取任何交易手续费，直到价格回到区间内，或你提取后重新开设一个区间。";

const COMPOUND_LINE =
  "Solana 上的 Raydium 和 Meteora 仓位支持一键复投（将已收取的手续费加回仓位）；Robinhood Chain 仓位不支持复投。";

const WHAT_IS: ZhHansGuide = {
  locale: "zh-hans",
  sourceSlug: "what-is-a-same-stock-lp-pool",
  sourceUpdated: "2026-11-14",
  slug: "what-is-a-same-stock-lp-pool",
  kind: "learn",
  path: GUIDE_ROUTES.whatIsSameStock,
  label: "什么是同股票 LP 池？",
  metaTitle: "什么是同股票 LP 池？代币化股票流动性入门",
  metaDescription:
    "同股票 LP 池把同一股票两家发行方的代币配对，如 TSLA/TSLAx、SPCX/SPCXx。了解其运作方式、LP 如何收取交易手续费，以及相关风险。",
  heroLabel: "教程",
  title: "什么是同股票 LP 池？",
  intro:
    "面向新手的入门教程：介绍把同一股票的两种代币化版本配对的流动性池，以及流动性提供者如何在其中收取交易手续费。",
  qas: [
    {
      id: "what",
      question: "什么是同股票 LP 池？",
      blocks: [
        p("同股票 LP 池是一种流动性池：池中两种代币追踪同一只股票，但来自两家不同的发行方，例如 Solana 上的 TSLA（Backpack Securities）和 TSLAx（xStocks）。交易者在这两个版本之间兑换，每笔兑换都支付池子手续费，流动性提供者（LP）在其价格区间有效期间收取这些交易手续费。"),
      ],
    },
    {
      id: "examples",
      question: "同股票池会把哪些代币配对？",
      blocks: [
        p("同股票池把一家发行方的代币，与另一家发行方代表同一股份的代币配对。"),
        ul(
          "Solana：Backpack Securities 代币与 xStocks 代币配对，例如 SPCX/SPCXx、TSLA/TSLAx 或 MSTR/MSTRx，位于 Raydium CLMM 或 Meteora DLMM。",
          "Robinhood Chain：Robinhood 股票代币与 Ondo Global Markets 代币配对，例如 NVDA/NVDAon，位于使用经过审查的 StablePairHook 的 Uniswap v4 池。",
        ),
        p("SoFinance 支持的流动性池实时列表见流动性池页面。"),
      ],
    },
    {
      id: "near-one",
      question: "为什么同股票池的价格通常接近对等？",
      blocks: [
        p("同股票池的价格通常接近对等，因为两种代币代表同一股份，任何一方都不应比另一方贵很多。当某个版本买家更多或更容易赎回时，仍会出现小幅溢价和折价，而兑换正是在弥合这些差距。部分代币使用股份乘数，因此池子的合理价格可能略微偏离 1。由于价格在窄幅区间内波动，LP 可以使用较窄的集中流动性区间。"),
      ],
    },
    {
      id: "fees",
      question: "LP 如何在同股票池中收取交易手续费？",
      blocks: [
        p("LP 按自己在当前价格上有效的流动性比例，分得每笔兑换的手续费。在集中流动性池中，你需要选择一个价格区间；只有当池子价格位于区间内时，你的仓位才会收取手续费。费率档位（例如 0.01% 或 0.05%）由池子设定，手续费取决于交易量，而不是股价上涨。手续费不保证。"),
      ],
    },
    {
      id: "vs-normal",
      question: "同股票池与股票/USDC 池有何不同？",
      blocks: [
        p("同股票池配对的是同一股票的两个版本，而股票/USDC 池配对的是股票和美元代币。在股票/USDC 池中，股票每次波动，相对价格都会随之变化，因此无常损失（impermanent loss）和超出区间的时间通常更大。在同股票池中，相对价格通常保持在窄幅区间内，但你的仓位仍持有股票代币，因此其美元价值会随股价变动。"),
      ],
    },
    {
      id: "risk-free",
      question: "同股票 LP 池没有风险吗？",
      blocks: [
        p("不是，同股票 LP 仓位可能亏损。仓位价值随股价变动；两家发行方之间的溢价或折价会造成无常损失；超出区间时不收取任何交易手续费；代币发行方可以冻结 Token-2022 代币。智能合约风险和网络风险同样存在。"),
      ],
    },
    {
      id: "sofinance",
      question: "SoFinance 能为同股票池做什么？",
      blocks: [
        p("SoFinance 是一款自托管工具，帮你查找同股票池、建议价格区间，并从你自己的钱包开设、复投和提取仓位。" + PRESETS_LINE + NO_REBALANCE_LINE + COMPOUND_LINE + "SoFinance 收取零绩效费，仅在为你兑换时收取 0.10% 的费用。"),
      ],
    },
  ],
  related: [
    { href: GUIDE_ROUTES.howToOpen, label: "如何开设 LP 仓位" },
    { href: GUIDE_ROUTES.impermanentLoss, label: "同股票池的无常损失" },
    RISKS_LINK,
  ],
  updated: "2026-11-14",
};

const HOW_TO_OPEN: ZhHansGuide = {
  locale: "zh-hans",
  sourceSlug: "how-to-open-an-lp-position",
  sourceUpdated: "2026-11-14",
  slug: "how-to-open-an-lp-position",
  kind: "learn",
  path: GUIDE_ROUTES.howToOpen,
  label: "如何开设 LP 仓位",
  metaTitle: "如何在 Raydium、Meteora 或 Robinhood Chain 上开设 LP 仓位",
  metaDescription:
    "分步说明：通过 SoFinance 用自己的钱包，在 Raydium、Meteora 或 Robinhood Chain 上开设同股票流动性仓位。",
  heroLabel: "教程",
  title: "如何开设 LP 仓位",
  intro:
    "分步教程：通过 SoFinance 在 Solana（Raydium 和 Meteora）与 Robinhood Chain 上开设同股票流动性仓位。",
  qas: [
    {
      id: "need",
      question: "开设 LP 仓位前需要准备什么？",
      blocks: [
        p("你需要一个浏览器钱包和用于存入的资产：在 Solana 上，需要 Phantom 等钱包以及 SOL、USDC 或股票代币；在 Robinhood Chain 上，需要 MetaMask 等 EVM 钱包以及股票代币和少量 ETH。除了投入的资金外，请额外保留少量 SOL 或 ETH 用于支付网络费。请确认代币发行方在你所在的地区提供其代币。"),
      ],
    },
    {
      id: "solana-steps",
      question: "如何通过 SoFinance 在 Raydium 或 Meteora 上开仓？",
      blocks: [
        p("在 Solana 上，Raydium CLMM 和 Meteora DLMM 池使用相同的 SoFinance 步骤，你的钱包只需签名一次。"),
        ol(
          "前往 sofinancelab.xyz/pools，选择一个同股票池，例如 TSLAx/TSLA 或 SPCXx/SPCX。Raydium 或 Meteora 标签显示该池所在的 DEX。",
          "点击 Open position，并连接你的 Solana 钱包。",
          "选择要存入的资产（SOL、USDC 或池中任一代币）及金额。",
          "查看建议的区间预设（Micro、Tight、Standard 或 Wide），它基于最近 7 天的手续费数据评分。你可以选择其他预设，或输入自定义区间。",
          "阅读预览：估算手续费 APR 及其 7 天时间窗口、兑换部分的 0.10% 费用、网络费、可退还的账户押金，以及你将持有的资产。",
          "点击 Add liquidity 并在钱包中批准。应用在发送前会再次模拟这笔交易。",
          "在 Portfolio 中找到该仓位。你可以在 Solscan 上核实这笔交易。",
        ),
      ],
    },
    {
      id: "raydium-vs-meteora",
      question: "Raydium 仓位和 Meteora 仓位有什么区别？",
      blocks: [
        p("Raydium CLMM 仓位是标准的 Raydium 仓位 NFT，价格区间以 tick（价格刻度）设定；Meteora DLMM 仓位则是由你的钱包拥有的 Meteora 仓位账户，流动性分布在多个 bin（价格档）上。在 SoFinance 中，两者的开仓、复投和提取方式相同。在 Meteora 上，区间预设会映射到池子的 bin，因此两个预设可能合并为一个。两种仓位也都可以不通过 SoFinance，直接在各自的 DEX 上管理。"),
      ],
    },
    {
      id: "rhc-steps",
      question: "如何在 Robinhood Chain 上开仓？",
      blocks: [
        p("在 Robinhood Chain 上，你可以在同一个流动性池页面，用 EVM 钱包开设 Uniswap v4 同股票仓位。"),
        ol(
          "在 sofinancelab.xyz/pools 上选择一个 Robinhood Chain 池，例如 NVDA/NVDAon。",
          "连接 EVM 钱包；应用会请求钱包切换到或添加 Robinhood Chain。",
          "输入代币和金额，查看区间和模拟预览。",
          "在钱包中批准。该仓位是标准的 Uniswap v4 仓位 NFT。",
        ),
        p("Robinhood Chain 仓位不支持复投；关闭仓位会返还池中的两种代币，不收取 SoFinance 费用。"),
      ],
    },
    {
      id: "after",
      question: "开仓后应该做什么？",
      blocks: [
        p("开仓后，请检查价格是否仍在你的区间内，因为只有在区间内时，仓位才会收取交易手续费。" + NO_REBALANCE_LINE + COMPOUND_LINE + "以池中两种代币提取时，SoFinance 费用为 0。"),
      ],
    },
    {
      id: "how-much",
      question: "第一个仓位应该存入多少？",
      blocks: [
        p("在了解区间如何运作的阶段，请从你能承受损失的金额开始。在最窄的预设中，存入金额过小可能导致报价无法结算，因此应用可能会建议你多存入一些。在同一区间内，存入金额较大时，手续费的收取比率通常低于估算所依据的参考金额对应的比率。手续费不保证。"),
      ],
    },
  ],
  related: [
    { href: GUIDE_ROUTES.whatIsSameStock, label: "什么是同股票 LP 池？" },
    RISKS_LINK,
  ],
  updated: "2026-11-14",
};

const IMPERMANENT_LOSS: ZhHansGuide = {
  locale: "zh-hans",
  sourceSlug: "impermanent-loss-on-same-stock-pools",
  sourceUpdated: "2026-11-14",
  slug: "impermanent-loss-on-same-stock-pools",
  kind: "learn",
  path: GUIDE_ROUTES.impermanentLoss,
  label: "同股票池的无常损失",
  metaTitle: "同股票池的无常损失（TSLA/TSLAx、SPCX/SPCXx）",
  metaDescription:
    "同股票 LP 池同样存在无常损失。了解它何时发生、在窄区间内可能有多大、一个示意示例，以及如何控制它。",
  heroLabel: "教程",
  title: "同股票池的无常损失",
  intro:
    "同股票池通常在窄幅区间内交易，因此无常损失往往较小，但并不为零。下面介绍它何时发生，以及如何看待它。",
  qas: [
    {
      id: "what",
      question: "什么是无常损失？",
      blocks: [
        p("无常损失（impermanent loss）是指你的 LP 仓位价值，与单纯持有相同代币时的价值之间的差额。它的成因是：当两种代币的相对价格变动时，池子会卖出变贵的代币、买入变便宜的代币。如果价格回到你入场时的水平，差额就会消失；如果你在差额存在时提取，它就会变成实际亏损。"),
      ],
    },
    {
      id: "applies",
      question: "同股票池也有无常损失吗？",
      blocks: [
        p("有，同股票池同样存在无常损失，但通常小于股票/USDC 池，因为两种代币追踪同一股份，通常在窄幅区间内交易。只要一家发行方的代币相对另一家出现溢价或折价，例如 TSLAx 略低于 TSLA，就会产生无常损失。部分代币使用股份乘数，因此池子的合理价格可能略微偏离 1。"),
      ],
    },
    {
      id: "when",
      question: "同一股票的两种代币为什么会出现价差？",
      blocks: [
        p("价差来自发行方及其市场之间的差异，而不是股票本身。"),
        ul(
          "某个版本的买家更多，或在其他交易场所的流动性更多。",
          "某家发行方的铸造和赎回更慢或更难，因此套利需要更长时间。",
          "某家发行方暂停、冻结或限制其代币。",
          "周末和休市期间，标的股票不交易，链上价格可能出现偏移。",
        ),
      ],
    },
    {
      id: "example",
      question: "在窄区间内，无常损失可能有多大？",
      blocks: [
        p("在窄区间内，最坏的情况是价格穿过你的整个区间，你的仓位最终全部变成较便宜的那种代币。仅为示意，非价格预测：以当前池子价格开设约 ±1% 的 Wide 区间，如果 TSLAx 跌至比该价格低 1% 并维持在那里，仓位将只持有 TSLAx，价值比持有原始组合低约 0.25%。区间越窄，越小的价格变动就会到达这一点。"),
      ],
    },
    {
      id: "fees-offset",
      question: "交易手续费能弥补无常损失吗？",
      blocks: [
        p("交易手续费可以抵消部分或全部无常损失，但并非总能做到。手续费取决于交易量，以及你的区间保持有效的时间；无常损失取决于价格路径。SoFinance 中的手续费 APR 估算没有计入无常损失，因此请将两者一起比较。手续费不保证。"),
      ],
    },
    {
      id: "limit",
      question: "如何控制同股票池的无常损失？",
      blocks: [
        p("你可以通过以下方式控制无常损失：选择与该交易对通常波动幅度相符的区间，留意发行方事件，并控制仓位规模，让自己能够等待暂时的价差消失。"),
        ul(
          "较宽的预设离开区间的次数更少，每次价格变动造成的损失也更小；较窄的预设在区间内时，每一美元收取的手续费更多。",
          "SoFinance 建议的预设基于 7 天的手续费数据评分；之后不会自动调整，因此请自行检查仓位。",
          "以池中两种代币提取时，SoFinance 费用为 0，因此你不必在价差中被迫卖出。",
        ),
      ],
    },
  ],
  related: [
    RISKS_LINK,
    { href: GUIDE_ROUTES.whatIsSameStock, label: "什么是同股票 LP 池？" },
  ],
  updated: "2026-11-14",
};

export const ZH_HANS_GUIDES: readonly ZhHansGuide[] = [WHAT_IS, HOW_TO_OPEN, IMPERMANENT_LOSS];

export function zhHansGuideBySlug(slug: string): ZhHansGuide | undefined {
  return ZH_HANS_GUIDES.find((page) => page.slug === slug);
}

/** The English page a translation was made from (always present: guides-zh-hans.test checks every pair). */
export function zhHansGuideSource(page: ZhHansGuide): GuidePage | undefined {
  return guideBySlug(page.kind, page.sourceSlug);
}

/** `/zh-hans/learn` index copy. Lists the translated guides; the other English guides are linked and marked （英文）. */
export const ZH_HANS_LEARN_INDEX = {
  path: GUIDE_ROUTES.learn,
  metaTitle: "教程：同股票 LP 入门指南",
  metaDescription: "同股票流动性池入门教程：什么是同股票池、如何在 Raydium、Meteora 或 Robinhood Chain 上开仓，以及无常损失。",
  title: "同股票 LP 入门讲解",
  subline: "简短教程，先回答最常见的问题：什么是同股票池、如何开仓，以及无常损失。定价与使用案例页面目前只有英文版。",
  learnGroup: "入门教程",
  englishGroup: "更多内容（英文）",
  englishLinks: [
    { href: GUIDE_ROUTES.fees, label: "定价（英文）" },
    { href: GUIDE_ROUTES.tslaUseCase, label: "TSLA 同股票 LP（英文）" },
    { href: GUIDE_ROUTES.spcxUseCase, label: "SPCX 同股票 LP（英文）" },
  ],
} as const;
