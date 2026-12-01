---
title: "Robinhood Chain 股票 LP：Uniswap v4 上的同股票池详解"
description: "Robinhood Chain 股票 LP：Robinhood 股票代币与 Ondo Stocks 在 Uniswap v4 池中配对，所需条件、成本与风险。"
datePublished: "2026-11-21"
dateModified: "2026-11-21"
sourceSlug: "robinhood-chain-stock-lp-uniswap-v4"
sourceDateModified: "2026-11-21"
hero:
  src: /blog/robinhood-chain-stock-lp-uniswap-v4/hero.png
  alt: "卡片示意：同一股票的 Robinhood 股票代币与 Ondo Stocks 代币，在 Robinhood Chain 上的 Uniswap v4 StablePair 池中配对"
faq:
  - question: "Robinhood Chain 是什么？"
    answer: "Robinhood Chain 是一条无需许可、兼容以太坊的 Layer 2，基于 Arbitrum 的平台构建，专为股票和 ETF 等代币化现实世界资产设计。它的公共主网于 2026年7月1日上线。它使用 ETH 支付 gas，链 ID 为 4663。"
  - question: "Robinhood Chain 上的同股票池是什么？"
    answer: "这是一个 Uniswap v4 池子，把 Robinhood 股票代币与同一股票的 Ondo Stocks 代币配对，例如 NVDA 与 NVDAon。两者追踪同一股票，所以池子通常在接近合理比值的位置交易，流动性提供者在区间有效时收取兑换手续费。"
  - question: "SoFinance 支持哪些 Robinhood Chain 同股票池？"
    answer: "截至 2026年11月21日，共有十一个 Uniswap v4 StablePair 池子：SPCX、NVDA、SPY、META、GOOGL、AAPL、MSTR、CRCL、TSLA、QQQ 和 GME，各自与其 Ondo Stocks 版本配对（例如 TSLA/TSLAon）。"
  - question: "我需要什么钱包？"
    answer: "一个 EVM 浏览器钱包，例如 MetaMask，并在 Robinhood Chain 上持有一些 ETH 用于支付网络费。连接时，SoFinance 会请钱包切换到或添加 Robinhood Chain。"
  - question: "Robinhood Chain 仓位可以复投手续费吗？"
    answer: "目前在 SoFinance 中不可以。一键复投适用于 Solana 上的 Raydium 和 Meteora 仓位。Robinhood Chain 仓位可以随时关闭，关闭时会返还两种池子代币以及仓位已收取的手续费。"
  - question: "费用是多少？"
    answer: "开仓时如果你存入资金的一部分被兑换，SoFinance 按兑换返回代币的 0.10% 收取；没有兑换就没有费用。关闭仓位不收取 SoFinance 费用。你还需要以 ETH 支付网络费，以及池子自身的兑换手续费，该手续费由 StablePair hook 设定，并随时间变化。"
  - question: "谁可以持有 Robinhood 股票代币和 Ondo Stocks？"
    answer: "两者都不在美国提供，也不向美国人士提供，而且两家发行方还限制其他司法管辖区。购买或存入前，请查看各发行方针对你所在地的条款。"
  - question: "为什么 Robinhood Chain 池子的交易量很低？"
    answer: "这些池子是新的。2026年11月21日，每个池子持有大约 $27k 到 $49k，但 24 小时内交易很少，所以它们的 7 天估算手续费 APR 接近于零。交易量可能变化；手续费估算会随之变化。手续费不保证。"
---

如今大部分同股票流动性都在 Solana 上，Backpack Securities 代币和 xStocks 在 Raydium 和 Meteora 上相互交易。Robinhood Chain 现在有了自己的版本：Robinhood 股票代币与 Ondo Stocks 在 Uniswap v4 池子中配对。本文解释这些池子如何运作、在其中提供流动性需要什么，以及需要注意什么。

相关事实已于 2026年11月21日（UTC）对照 Robinhood、Ondo 和 Uniswap 的资料以及我们自己的流动性池页面进行核对。

**披露**：我们打造了 SoFinance，它列出并可开设这些 Robinhood Chain 池子。我们与 Robinhood、Ondo 或 Uniswap 没有关联。

## Robinhood Chain 是什么

Robinhood Chain 是一条无需许可、兼容以太坊的 Layer 2，基于 Arbitrum 的平台构建，面向股票和 ETF 等代币化现实世界资产。它的公共主网于 2026年7月1日上线。实用信息：

- Gas 以 **ETH** 支付。
- 链 ID **4663**；区块浏览器 **robinhoodchain.blockscout.com**。
- 任何 EVM 钱包都可以连接。Robinhood Wallet 原生支持。
- 它与 Robinhood 的券商应用是分开的；链上活动不会涉及券商账户。

## 每个池子中的两种代币

- **Robinhood 股票代币**（Robinhood Stock Tokens），由 Robinhood Assets (Jersey) Limited 发行。Robinhood 将其描述为代币化债务证券，提供标的股票的经济敞口，但不赋予对该股票的法律权利或实益权利。
- **Ondo Stocks**（原名 Ondo Global Markets），带有 “on” 后缀：NVDAon、TSLAon、SPYon。Ondo 表示它们由标的股票支持，符合条件的用户可以铸造和赎回。

在 SoFinance 上，Robinhood 代币以普通股票代码显示（NVDA），Ondo 代币带后缀显示（NVDAon）。Ondo 自己的公告把 Robinhood 一侧称为 NVDArh。

Ondo 于 2026年10月27日宣布，其代币可以跨链到 Robinhood Chain，并且有 11 个股票代码拥有与 Robinhood 股票代币配对的 Uniswap v4 StablePair 池子。给出的理由之一：这 11 个 Ondo Stocks 可以在 Ethereum 和 BNB Chain 上全天候铸造和赎回，包括周末，而 Robinhood 代币的铸造和赎回窗口在周末关闭。这一差异可能让两个版本在一段时间内价格偏离，而通过池子兑换是交易者消除价差的一种方式。

## 池子如何运作

这些是使用名为 StablePairHook 的 hook 的 Uniswap v4 池子。简单来说：

- 池子是一个集中流动性池，类似 Solana 上的 Raydium CLMM。你选择一个价格区间，当池子价格处于区间内时收取一部分兑换手续费。
- 手续费是**动态**的：由 hook 设定并随时间变化，而不是像 0.05% 这样的固定档位。这就是为什么我们的流动性池页面不为这些池子显示固定的手续费档位。
- SoFinance 只列出使用经过审查、设置符合预期的 StablePairHook 的池子。如果某个池子的 hook 或手续费配置不同，就不会被列出。

## 目前的池子

截至 2026年11月21日，SoFinance 列出了十一个 Robinhood Chain 同股票池：

- [SPCX / SPCXon](/zh-hans/pools/spcx-spcxon)（SpaceX）
- [NVDA / NVDAon](/zh-hans/pools/nvda-nvdaon)（Nvidia）
- [SPY / SPYon](/zh-hans/pools/spy-spyon)（S&P 500 ETF）
- [META / METAon](/zh-hans/pools/meta-metaon)（Meta）
- [GOOGL / GOOGLon](/zh-hans/pools/googl-googlon)（Alphabet）
- [AAPL / AAPLon](/zh-hans/pools/aapl-aaplon)（Apple）
- [MSTR / MSTRon](/zh-hans/pools/mstr-mstron)（Strategy）
- [CRCL / CRCLon](/zh-hans/pools/crcl-crclon)（Circle）
- [TSLA / TSLAon](/zh-hans/pools/tsla-tslaon)（Tesla）
- [QQQ / QQQon](/zh-hans/pools/qqq-qqqon)（Nasdaq-100 ETF）
- [GME / GMEon](/zh-hans/pools/gme-gmeon)（GameStop）

当天约 15:20 UTC，在我们的[流动性池页面](/zh-hans/pools)上，每个池子持有大约 $27k 到 $49k 的流动性，但 24 小时交易量很小，从 $0 到约 $480。交易如此之少，7 天估算手续费 APR（在最佳区间存入 $1,000）接近于零，最高 0.03%。这就是一个新交易场所的真实情况：流动性已经到位，交易还没有跟上。非价格预测。手续费不保证。

## 如何开仓

你需要一个 EVM 浏览器钱包，其中有你在 Robinhood Chain 上持有的股票代币，以及少量用于 gas 的 ETH。

1. 打开[流动性池页面](/zh-hans/pools)，选择一个 Robinhood Chain 池子，例如 [NVDA / NVDAon](/zh-hans/pools/nvda-nvdaon)。
2. 连接你的 EVM 钱包。SoFinance 会查找主动声明自己的钱包（MetaMask 排在第一位），并请你的钱包切换到或添加 Robinhood Chain。
3. 输入你想存入的金额。如果你只持有两种代币中的一种，会把其中一部分兑换成另一种。兑换有 0.05% 的价格保护限制；如果价格变动超过这个幅度，兑换会失败，而不是以更差的价格成交。
4. 查看预览，包括按兑换返回代币收取的 0.10% SoFinance 费用（仅在发生兑换时），然后在钱包中签名。

仓位是你钱包中的一个标准 Uniswap v4 仓位。SoFinance 从不持有你的密钥或代币。

## 管理与关闭

- **随时关闭**。关闭仓位会返还两种池子代币以及仓位已收取的手续费。SoFinance 不对关闭收取费用。Robinhood Chain 上没有转换为 USDC 的退出方式。
- **目前不支持复投**。一键复投适用于 Solana 上的 Raydium 和 Meteora 仓位，不适用于 Robinhood Chain。Solana 上的运作方式参见[如何复投 LP 交易手续费](/zh-hans/blog/compound-lp-trading-fees-raydium-meteora)。
- **不支持 AI 智能体**。我们的 MCP 服务器只覆盖 Solana 池子。
- **超出区间**。和任何集中流动性池一样，价格处于区间之外时，仓位不收取手续费。参见[LP 仓位超出区间](/zh-hans/blog/lp-position-out-of-range)。

## 风险

- **股票价格**。两种代币追踪同一股票，所以仓位的美元价值随股价变动。
- **发行方差异**。Robinhood 和 Ondo 版本可能相互以溢价或折价交易，尤其是在其中一家发行方的铸造和赎回窗口关闭时。这会让你的仓位转向更便宜的代币（无常损失）。
- **两家发行方，两种结构**。这些代币有不同的法律结构和发行方控制权。请阅读两家发行方的条款。
- **智能合约**。Uniswap v4、StablePairHook、代币合约和跨链桥可能存在漏洞。
- **资格**。两种代币都不在美国提供，也不向美国人士提供，而且两家发行方还限制其他司法管辖区。

## 常见问题

### Robinhood Chain 是什么？

Robinhood Chain 是一条无需许可、兼容以太坊的 Layer 2，基于 Arbitrum 的平台构建，专为股票和 ETF 等代币化现实世界资产设计。它的公共主网于 2026年7月1日上线。它使用 ETH 支付 gas，链 ID 为 4663。

### Robinhood Chain 上的同股票池是什么？

这是一个 Uniswap v4 池子，把 Robinhood 股票代币与同一股票的 Ondo Stocks 代币配对，例如 NVDA 与 NVDAon。两者追踪同一股票，所以池子通常在接近合理比值的位置交易，流动性提供者在区间有效时收取兑换手续费。

### SoFinance 支持哪些 Robinhood Chain 同股票池？

截至 2026年11月21日，共有十一个 Uniswap v4 StablePair 池子：SPCX、NVDA、SPY、META、GOOGL、AAPL、MSTR、CRCL、TSLA、QQQ 和 GME，各自与其 Ondo Stocks 版本配对（例如 TSLA/TSLAon）。

### 我需要什么钱包？

一个 EVM 浏览器钱包，例如 MetaMask，并在 Robinhood Chain 上持有一些 ETH 用于支付网络费。连接时，SoFinance 会请钱包切换到或添加 Robinhood Chain。

### Robinhood Chain 仓位可以复投手续费吗？

目前在 SoFinance 中不可以。一键复投适用于 Solana 上的 Raydium 和 Meteora 仓位。Robinhood Chain 仓位可以随时关闭，关闭时会返还两种池子代币以及仓位已收取的手续费。

### 费用是多少？

开仓时如果你存入资金的一部分被兑换，SoFinance 按兑换返回代币的 0.10% 收取；没有兑换就没有费用。关闭仓位不收取 SoFinance 费用。你还需要以 ETH 支付网络费，以及池子自身的兑换手续费，该手续费由 StablePair hook 设定，并随时间变化。

### 谁可以持有 Robinhood 股票代币和 Ondo Stocks？

两者都不在美国提供，也不向美国人士提供，而且两家发行方还限制其他司法管辖区。购买或存入前，请查看各发行方针对你所在地的条款。

### 为什么 Robinhood Chain 池子的交易量很低？

这些池子是新的。2026年11月21日，每个池子持有大约 $27k 到 $49k，但 24 小时内交易很少，所以它们的 7 天估算手续费 APR 接近于零。交易量可能变化；手续费估算会随之变化。手续费不保证。

## 资料来源

第三方资料均为英文。

- Robinhood newsroom：[Robinhood Chain mainnet, Stock Tokens](https://robinhood.com/newsroom/robinhood-accelerates-global-expansion-robinhood-chain-mainnet-stock-tokens-agentic-trading/)（2026年7月1日）
- Robinhood support：[Robinhood Chain](https://robinhood.com/us/en/support/articles/robinhood-chain-mainnet/) 和 [Robinhood Chain docs](https://docs.robinhood.com/chain/)
- Ondo Finance：[Ondo Stocks are live on Robinhood Chain with Uniswap StablePair pools](https://ondo.finance/blog/ondo-stocks-live-on-robinhood-chain-and-uniswap)（2026年10月27日）和 [Ondo Stocks](https://ondo.finance/ondo-stocks)
- [SoFinance 流动性池页面](/zh-hans/pools)，读取于 2026年11月21日约 15:20 UTC；[定价（英文）](/fees)；[风险说明](/zh-hans/docs/risks)

---

*数据核对于 2026年11月21日（UTC）。提供流动性可能亏损。不构成财务建议。非价格预测。手续费不保证。*
