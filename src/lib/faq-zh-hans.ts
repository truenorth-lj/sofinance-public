import type { FaqItem, FaqSection } from "@/lib/faq";

/**
 * Simplified Chinese `/zh-hans/faq` (B2): a 1:1 translation of `faq.ts`, same section ids and question order, every
 * number as in English (en-US digits). The page chrome (title, subline, risk line) is here too, next to the copy it
 * frames. `sourceAsOf` pins the English pool-list date this translation follows; zh-hans-content.test fails when the
 * English FAQ moves on without it.
 */

export const ZH_HANS_FAQ_SOURCE_AS_OF = "30 October 2026";

/** 1:1 with `FAQ_COMPOUND_REBALANCE`. Shared with `/llms.txt`; the page and JSON-LD read it through the sections below. */
export const ZH_HANS_FAQ_COMPOUND_REBALANCE: FaqItem = {
  question: "SoFinance 会自动复投或自动再平衡吗？",
  answer: "不会。在 Solana 上你可以一键把已领取的手续费复投回仓位，每笔交易都由你的钱包签名。",
};

const POOLS_AS_OF = "2026年10月30日";

const SOLANA_POOLS =
  "SpaceX（SPCX/SPCXx）、Strategy（MSTR/MSTRx）、Nvidia、Alphabet、Apple、Tesla、Meta、Amazon、Intel、AMD、Broadcom、SanDisk、SK hynix 和 Robinhood";

const ROBINHOOD_CHAIN_POOLS = "SPCX、NVDA、SPY、META、GOOGL、AAPL、MSTR、CRCL、TSLA、QQQ 和 GME";

export const ZH_HANS_FAQ_PAGE = {
  metaTitle: "常见问题：LP 手续费、xStocks 与代币化股票",
  metaDescription: "流动性提供者如何收取交易手续费，xStocks、Backpack 与 Robinhood 股票代币是什么，如何在链上购买股票。",
  title: "关于同股票 LP 的问题",
  sublineBefore: "流动性提供者如何收取交易手续费、代币化股票是什么，以及 SoFinance 的定位。分步教程请参阅",
  docsLink: "文档",
  sublineAfter: "。",
  riskLine: "提供流动性可能亏损。手续费 APR 数据是基于近期时间窗口的估算，不是承诺。不构成投资建议。",
  readRisksBefore: "开仓前请阅读",
  risksLink: "风险说明",
  readRisksAfter: "。",
} as const;

export const ZH_HANS_FAQ_SECTIONS: readonly FaqSection[] = [
  {
    id: "lp-fees",
    title: "LP 与交易手续费",
    items: [
      {
        question: "流动性提供者如何收取交易手续费？",
        answer:
          "每一笔经过池子的兑换都要支付该池子的手续费。流动性提供者（LP）把两种代币存入池子，手续费按各 LP 在当前价格上的有效流动性比例分配。在集中流动性池中（Solana 上的 Raydium CLMM 和 Meteora DLMM，Robinhood Chain 上的 Uniswap v4），你选择一个价格区间，只有当池子价格处于该区间内时，你的仓位才会收取手续费。在 SoFinance 上，你选择一个同股票池，查看建议的区间，然后从你自己的钱包开仓。在 Solana 上，你可以随时复投已收取的手续费或提取；在 Robinhood Chain 上，你可以随时关闭仓位，取回两种池子代币以及仓位已收取的手续费。提供流动性可能亏损；参见下方的风险问题。",
      },
      {
        question: "价格离开我的 LP 区间时会怎样？",
        answer:
          "在价格回到你的区间内或你开设新区间之前，仓位停止收取交易手续费。超出区间时，仓位最终也只会持有两种代币中的一种。SoFinance 不会自动移动你的区间：由你决定是等待、用新区间重新开仓，还是提取。窄区间显示的估算手续费 APR 更高，但更常离开区间。",
      },
      {
        question: "手续费 APR 就是我实际能拿到的吗？",
        answer:
          "不是。手续费 APR 是基于近期数据的估算，不是承诺。池子数据为（24h 池子手续费 / TVL）x 365，是池子层面的毛数据。在 Solana 上开仓前显示的区间估算使用最近 7 个完整日的交易量，并假设这种模式会持续。两者都不包含无常损失、兑换成本或网络费，你自己的结果取决于价格路径、区间和存入金额。SoFinance 会标明每个数据所依据的时间窗口。",
      },
      {
        question: "什么是无常损失？它适用于同股票池吗？",
        answer:
          "无常损失是持有两种代币与把它们作为流动性提供之间的差距：当相对价格变动时，池子会把你的仓位转向变便宜的那种代币。在 MSTR/MSTRx 这样的同股票池中，两种代币追踪同一股票，因此相对价格通常保持接近，但两家发行方的代币仍可能以溢价或折价交易，而且有些代币使用股份乘数，所以池子的合理价格可能略微偏离 1。这一差距加上智能合约风险，意味着在同股票池中做 LP 仍可能比单纯持有亏损。",
      },
      {
        question: "什么是同股票池，例如 MSTR/MSTRx 或 SPCX/SPCXx？",
        answer:
          "这是两边都是同一标的股票、但来自两家发行方的池子。在 Solana 上，是 Backpack Securities 代币（例如 MSTR）与 xStocks 代币（例如 MSTRx）在 Raydium 或 Meteora 上配对。在 Robinhood Chain 上，是 Robinhood 股票代币与同一股票的 Ondo Global Markets 代币（例如 NVDA/NVDAon）在 Uniswap v4 上配对。交易者在两个版本之间兑换，每笔兑换都支付池子手续费。由于两种代币追踪同一股票，相对价格通常保持在一个窄幅区间内，这让窄区间变得可行。有些代币使用股份乘数，所以池子的合理价格可能略微偏离 1。",
      },
      ZH_HANS_FAQ_COMPOUND_REBALANCE,
    ],
  },
  {
    id: "tokenized-stocks",
    title: "代币化股票",
    items: [
      {
        question: "xStocks 是什么？",
        answer:
          "xStocks 是由 Backed Assets 发行的代币化美国股票和 ETF。每个代币（例如 TSLAx 或 MSTRx）都由托管机构持有的标的股票 1:1 支持，并以 Token-2022 代币的形式在 Solana 上发行。它们全天候在链上交易，可以存放在 Solana 钱包中，在 DEX 和聚合器上兑换，并用于 DeFi，包括 SoFinance 的同股票池。它们不向美国人士以及其他部分司法管辖区提供。",
      },
      {
        question: "Backpack Securities 代币化股票是什么？与 xStocks 有何不同？",
        answer:
          "Backpack Securities 允许符合条件的用户在 Backpack 账户中购买美国股票，并以代币形式提取到 Solana（例如 SPCX、MSTR、TSLA）。每个代币都可以通过存回 Backpack，按 1:1 赎回标的股票。xStocks 来自另一家发行方 Backed，使用股票代码加 x 的形式（例如 SPCXx）。两者追踪同一股票，所以这两个版本可以在同一个池子中配对。",
      },
      {
        question: "SoFinance 支持哪些池子？",
        answer: `SoFinance 在两条链上列出同股票池。Solana 上：配对 Backpack Securities 与 xStocks 代币的 Raydium CLMM 和 Meteora DLMM 池子；截至 ${POOLS_AS_OF}，包括 ${SOLANA_POOLS}，其中一些有不止一个手续费档位，另外还有一个 USDC/USDT 池子。Robinhood Chain 上：11 个 Uniswap v4 池子，使用经过审查的 StablePairHook，把 Robinhood 股票代币与其 Ondo Global Markets 版本配对，覆盖 ${ROBINHOOD_CHAIN_POOLS}。实时列表（含每个池子的手续费档位、TVL 和 24h 交易量）见 sofinancelab.xyz/pools。`,
      },
      {
        question: "我需要什么钱包？",
        answer:
          "Solana 池子需要 Phantom 等 Solana 浏览器钱包：应用会列出你的浏览器通过 Wallet Standard 提供的 Solana 钱包。Robinhood Chain 池子需要 EVM 浏览器钱包：应用会查找通过 EIP-6963 声明自己的钱包，把 MetaMask 排在第一位，找不到时回退到浏览器默认注入的钱包，然后请钱包切换到或添加 Robinhood Chain。两种情况下密钥都由你保管；SoFinance 只请求你的钱包签名。",
      },
      {
        question: "钱包里闲置的代币化股票可以用来做什么？",
        answer:
          "你可以继续持有，在借贷协议支持的地方用作抵押品，或者提供流动性。通过 SoFinance，你可以把 MSTRx 或 SPCX 等闲置代币放入同股票池，在价格保持在你的区间内时收取交易手续费。如果你只持有一个版本，开仓时会把其中一部分兑换成另一边。SoFinance 对这笔兑换收取 0.10%：在 Solana 上，按你存入资金中被兑换的部分、以你存入的代币收取；在 Robinhood Chain 上，按兑换返回的代币收取。如果不需要兑换，就没有 SoFinance 费用。仓位始终在你自己的钱包中。",
      },
      {
        question: "SoFinance 是托管式的吗？网站下线怎么办？",
        answer:
          "SoFinance 是自托管的。它从不持有你的私钥或代币；每个操作都是你在自己的钱包中签名的交易，可以在区块浏览器上查看：Solana 用 Solscan（solscan.io），Robinhood Chain 用 Robinhood Chain Blockscout 浏览器（robinhoodchain.blockscout.com）。在 Solana 上，你的仓位是标准的 Raydium 仓位 NFT；在 Robinhood Chain 上，是标准的 Uniswap v4 仓位 NFT，所以你仍然可以直接通过底层协议管理或提取。自托管不等于没有风险：智能合约风险和市场风险依然存在。",
      },
      {
        question: "使用 SoFinance 要花多少钱？",
        answer:
          "SoFinance 只在替你进行兑换时收取 10 个基点（0.10%）的协议费，具体按什么收取因链而异。在 Solana 上：开仓或追加仓位（按你存入资金中被兑换的部分、以你存入的代币收取），复投（按为再平衡而兑换的已领取代币收取），以及提取为 USDC 或其他单一代币（按被转换的代币收取）；以两种原始池子代币提取则没有 SoFinance 费用。在 Robinhood Chain 上：开仓（按兑换返回的代币收取）；关闭仓位没有 SoFinance 费用，返还两种池子代币，不提供转换为 USDC 的选项。你还需要支付网络费、兑换路由成本，以及在 Solana 上关闭仓位时大部分会退回的少量账户押金。签名前，预览会列出每一项费用。",
      },
      {
        question: "AI 智能体可以替我使用 SoFinance 吗？",
        answer:
          "可以，但有限制。SoFinance 运行一个 MCP 服务器。你在 sofinancelab.xyz/app/ai 连接 Solana 钱包并签署一条消息来创建短期访问令牌后，AI 助手可以列出 Solana 同股票池、为仓位报价，并准备未签名、已模拟的交易，用于开设、追加、复投或提取 Raydium 仓位。每一笔仍须由你的钱包签名。同一服务器还有两个只读的 Base 工具，列出 Coinbase 代币化股票池（Aerodrome Slipstream 和 Uniswap v4），并根据过去的小时收盘价建议一个价格范围。它们不准备交易。第三个 Base 工具会准备一笔未签名的 Uniswap v4 添加流动性交易，供你的钱包签名。它不签名也不广播，并且会拒绝定位在美国的请求。Robinhood Chain 池子不能通过 MCP 服务器使用。",
      },
    ],
  },
  {
    id: "buying-onchain",
    title: "在链上购买股票",
    items: [
      {
        question: "如何在链上购买美国股票？",
        answer:
          "SoFinance 不出售股票。常见途径有：（1）Backpack Securities：在支持的地区，通过已验证的 Backpack 账户购买股票，再以代币形式提取到 Solana 钱包；（2）通过上架 xStocks 的交易所购买，再提取到 Solana 钱包；（3）在 Jupiter 或 Raydium 等 DEX 或聚合器上用 USDC 兑换代币化股票；（4）在 Robinhood Chain 上，在发行方向你提供的情况下获取 Robinhood 股票代币和 Ondo Global Markets 代币。请先查看发行方和交易场所的资格规则。持有代币后，你可以在 SoFinance 上把它们组成同股票池，收取交易手续费。",
      },
      {
        question: "如果我不住在美国，可以购买代币化美国股票吗？",
        answer:
          "这取决于你所在的地区以及每家发行方的规则。xStocks 等代币化股票一般不向美国人士提供，而且每家发行方都会限制其他一些国家。购买前请阅读发行方针对你所在国家或地区的条款。SoFinance 不决定资格，也无法改变资格规则。",
      },
      {
        question: "SoFinance 是券商吗？它会给我股票吗？",
        answer:
          "不是。SoFinance 不是券商，不出售或发行股票，也不持有你的资产。它是一个 LP 工具：帮助已经持有代币化股票、或在开仓时兑换成代币化股票的人，在 Raydium、Meteora 或 Uniswap v4 上提供流动性。赎回为真实股票等权利来自代币发行方，而不是 SoFinance。",
      },
    ],
  },
];
