---
title: "如何在 Solana 上提供流动性：同股票 LP 指南，以及 Raydium、Orca 与 Meteora 对比"
description: "分步讲解如何在 TSLA/TSLAx 等同股票池开集中流动性仓位，并对比 Raydium CLMM、Orca Whirlpools 和 Meteora DLMM"
datePublished: "2026-11-20"
dateModified: "2026-11-20"
sourceSlug: "how-to-provide-liquidity-raydium-orca-meteora"
sourceDateModified: "2026-11-20"
hero:
  src: /blog/how-to-provide-liquidity-raydium-orca-meteora/hero.png
  alt: "Raydium CLMM、Orca Whirlpools 和 Meteora DLMM 在手续费档位、区间设置、手续费领取、奖励和同股票池覆盖方面的比较表"
faq:
  - question: "在 Solana 上提供流动性最简单的方式是什么？"
    answer: "在 Raydium、Orca 或 Meteora 上选择一个有真实流动性的池子，连接一个持有少量 SOL（用于手续费和租金）的自托管钱包，在一个价格区间内存入两种代币，然后签名。在观察区间如何表现的过程中，从小额开始。"
  - question: "Raydium CLMM、Orca Whirlpools 和 Meteora DLMM 有什么区别？"
    answer: "Raydium CLMM 和 Orca Whirlpools 使用 tick，并给你一个仓位 NFT。Meteora DLMM 使用价格 bin，允许你在区间内塑造流动性形状（Spot、Curve 或 Bid-Ask），并用程序账户而不是 NFT 记录你的仓位。手续费档位、协议从手续费中抽取的份额以及租金成本也各不相同。"
  - question: "Orca 有 xStocks 或同股票池吗？"
    answer: "有。2026年11月20日（UTC），Orca 上至少有八只股票的同股票 Whirlpool 流动性超过 $1,000，包括 NVDA/NVDAx、MSTR/MSTRx、HOOD/HOODx、GOOGL/GOOGLx、AMZN/AMZNx 和 SPCX/SPCXx。SoFinance 支持其中的 NVDA/NVDAx；其他池子需要使用 Orca 自己的应用。"
  - question: "开仓需要两种代币吗？"
    answer: "对于包含当前价格的区间，通常需要。如果价格位于区间的一侧边缘附近，你主要需要其中一种代币。完全高于或低于当前价格的区间只需要一种代币，但在价格进入区间之前不会收取手续费。"
  - question: "开仓需要多少 SOL？"
    answer: "足够支付网络费和租金即可。Orca 列出的可退还仓位租金约为 0.0088 SOL；Meteora DLMM 列出的约为 0.059 SOL，同样可退还。如果你的区间会开启新的 tick 数组或 bin 数组，两者都可能增加一笔不可退还的费用。Raydium 会在你签名前在界面上显示其租金。"
  - question: "交易手续费会自动复投吗？"
    answer: "在 Raydium、Orca 或 Meteora 上默认都不会。手续费在仓位中累积，直到你领取（collect、harvest 或 claim）或关闭仓位。"
  - question: "价格离开我的区间时会怎样？"
    answer: "仓位停止收取交易手续费，并且只持有两种代币中的一种。如果价格回到区间内，它会重新开始收取。否则，你可以关闭它并开设新的区间。"
  - question: "同股票池会亏损吗？"
    answer: "会。两种代币的价格可能相互偏离，发行方可能冻结或限制代币，成本也可能超过你收取的手续费。手续费不保证。"
---

流动性仓位让你从经过池子的兑换中收取交易手续费。在 Solana 上，三大集中流动性交易场所是 Raydium CLMM、Orca Whirlpools 和 Meteora DLMM。这三者现在都列出了“同股票”池：两种追踪同一股票的代币，例如 TSLA（由 Backpack Securities 发行）和 TSLAx（一个 xStock），或者 Anthropic 的 ANT 和 ANTx。

本指南做两件事。第一，分步讲解如何开仓，并说明对同股票池重要的细节。第二，使用各项目自己的文档和实时池子数据，对三个交易场所进行并排比较。所有内容都在 2026年11月20日（UTC）核对。某个交易场所没有公布数字时，我们会明确说明。

**披露**：我们打造了 SoFinance，这是一个在 Raydium、Meteora 和部分 Orca Whirlpools 上（以及 Robinhood Chain 上的 Uniswap v4）开设同股票仓位的工具。我们尽力让这个比较保持公平，本文的任何内容都不是建议使用或回避任何交易场所。

## 一段话说明什么是同股票池

同股票池把两种提供同一公司敞口的代币配对。由于两边应该以接近相同的价格交易，池子价格通常保持在 1.00 附近，它们之间的兑换来自在两家发行方代币之间转换的交易者和路由。这就是为什么这些池子常常使用最低的手续费档位（0.01% 到 0.05%）和非常窄的区间。窄不等于安全：两种代币由不同的公司、按不同的条款发行，它们之间的价格仍然可能变动。下面的风险部分会进一步说明。更详细的介绍请参阅[什么是同股票 LP 池？](/zh-hans/learn/what-is-a-same-stock-lp-pool)。

## 集中流动性如何运作（简要版）

在经典的 AMM 池中，你的存入资金分布在所有可能的价格上。在集中流动性池中，你选择一个**价格区间**。只有当池子价格处于该区间内时，你的存入资金才会发挥作用，也才会收取交易手续费。

- **Raydium CLMM** 和 **Orca Whirlpools** 把价格划分为 *tick*。每个 tick 是 0.01% 的价格步长，你的区间边界必须落在池子 tick 间距的倍数上。每个仓位都是你钱包中的一个 NFT。
- **Meteora DLMM** 把价格划分为 *bin*。每个 bin 在一个价格上持有流动性，bin 之间的间隔是池子的 *bin step*（在我们查看的同股票池中，1 个基点 = 0.01%）。每个仓位都是你的钱包拥有的一个程序账户，而不是 NFT。

当价格离开你的区间时，仓位只持有两种代币中的一种，并且不收取任何手续费，直到价格回来，或者你关闭它并开设新的区间。三个交易场所默认都不会替你移动区间。

## 分步说明：如何在同股票池开设 LP 仓位

三个交易场所的步骤几乎相同。差异会在文中注明。

### 1. 确认你可以持有这些代币

代币化股票并非在所有地方都可以获取。购买或存入前，请阅读发行方的条款，确认他们为你所在的国家提供服务。Solana 上的 xStocks 和 Backpack Securities 代币都在 mint 上设置了冻结权限（你可以在任何 Solana 区块浏览器上看到），这意味着发行方可以冻结代币账户。

### 2. 设置 Solana 钱包并准备一些 SOL

使用 Phantom、Solflare 或 Backpack 等自托管钱包。保留 SOL 用于网络费**和**租金。租金是 Solana 为创建账户收取的可退还押金：

- **Orca**：每个仓位约 0.0088 SOL，关闭时退还。如果你的区间触及一个尚无人使用的 tick 数组，还要再付约 0.07 SOL，不予退还（Orca 称这种情况不常见）。
- **Meteora DLMM**：每个仓位约 0.059 SOL，关闭时退还；对于宽于 69 个 bin 的区间，还需支付可退还的扩展租金。如果你的区间触及尚无人使用的 bin，每个新的 bin 数组约 0.075 SOL，不予退还。
- **Raydium CLMM**：仓位账户在关闭时退还。第一个触及某个 tick 数组的仓位要支付该数组的租金，且永远不予退还。Raydium 的文档没有公布固定的 SOL 数额；界面会在你签名前显示。

### 3. 获取你要存入的代币

对于处于区间内的仓位，你通常需要两种代币，例如 TSLA 和 TSLAx。如果当前价格位于区间的一侧边缘附近，你主要需要其中一种。你可以在交易场所本身兑换，也可以通过 Jupiter 等聚合器兑换。在流动性较薄的同股票池中，兑换前请检查价格影响。

### 4. 找到正确的池子，并核对 mint

按股票代码搜索，然后**确认两个 mint 地址**都与发行方的官方代币一致。许多同股票配对有多个不同手续费档位的池子，其中一些几乎没有流动性。2026年11月20日（UTC），Orca 列出了六个 SPCX/SPCXx 池子，其中四个持有的流动性不到 $1。请选择一个有真实流动性和近期交易量的池子。

[查看这个池子的手续费估算 →](/zh-hans/pools/tsla-tslax?utm_source=blog&utm_medium=cta&utm_content=how-to-provide-liquidity-raydium-orca-meteora)

### 5. 选择手续费档位

同股票池大多处于 0.01%–0.05% 档位。较低的手续费通常吸引更多交易量，因为路由偏好便宜的池子；较高的手续费每笔兑换收取更多，但兑换可能更少。有两个交易场所在基础费率之上增加了动态手续费：

- **Orca** 的 “Adaptive Fee” 池子在价格快速变动时提高手续费。
- **Meteora DLMM** 在兑换于短时间内跨越许多 bin 时增加可变手续费。
- **Raydium CLMM** 池子也可以在手续费档位之上设置动态手续费。

### 6. 设置你的区间

- **Raydium**：输入下限价格和上限价格。如果仓位将超出区间或为单边仓位，界面会提醒你。
- **Orca**：在 Liquidity Terminal 中选择 *Custom*，然后在图表上拖动区间、选择 ±% 预设或输入价格。Orca 还提供 *Full range*。
- **Meteora**：设置 Min 和 Max 价格（默认是当前价格周围 69 个 bin，每个仓位最多 1,400 个 bin），然后选择流动性形状：**Spot**（均匀）、**Curve**（中间附近流动性更多）或 **Bid-Ask**（边缘附近更多）。

对于同股票池，围绕 1.00 设置百分之零点几的区间很常见。更窄的区间在价格保持在其中时每一美元收取更多，也会更早超出区间。更宽的区间持续更久，每一美元收取更少。

### 7. 检查成本并签名

批准前，请检查：代币数量、区间、网络费、可退还和不可退还的租金，以及滑点。然后在钱包中批准。

### 8. 领取手续费并管理仓位

在这三个交易场所上，手续费都不会自动加回你的仓位。你需要自己领取：

- **Raydium**：在你减少流动性或关闭仓位时支付手续费和奖励（减少量为零的操作只领取手续费）。
- **Orca**：对单个仓位使用 *Harvest*，或在 Portfolio 页面使用 *Harvest All*。
- **Meteora**：在仓位面板中领取手续费。*Withdraw and Close* 会移除所有内容并退还仓位租金。

如果价格离开你的区间，你可以选择等待，或者关闭并开设新的区间。每个新区间都意味着新的交易费，可能还有新的租金。

## Raydium、Orca 与 Meteora：并排比较

每一行的来源都列在表格下方。“LP 份额”是每笔兑换手续费在协议抽成之后归流动性提供者的部分。

| | **Raydium CLMM** | **Orca Whirlpools** | **Meteora DLMM** |
|---|---|---|---|
| 流动性模型 | 集中流动性，tick（Uniswap v3 风格） | 集中流动性，tick（Uniswap v3 风格）；另有全区间的 “Splash” 池 | 离散价格 bin；同一时间只有一个活跃 bin |
| 手续费档位 | 现行配置从 0.01% 到 4%（0.05% 及以下档位的 tick 间距为 1） | 0.01%、0.02%、0.04%、0.05%、0.16%、0.30%、0.65%、1%、2% | 每个池子随 bin step 设定基础费率；我们找到的同股票池使用 bin step 1 和 0.01% 的基础费率 |
| 动态手续费 | 每个池子可选 | 可选的 “Adaptive Fee” 池子 | 配置后在基础费率之上收取可变手续费 |
| 每笔兑换手续费中的 LP 份额 | 现行配置下为 84%（协议 12%，基金 4%） | 87%（Orca DAO 金库 12%，Climate Fund 1%） | 标准池子为 90%（协议 10%）；launch 池子为 80% |
| 如何设置区间 | 在 tick 上设定下限和上限价格 | 自定义区间（拖动、±% 预设、价格）或全区间 | 以 bin 设定最低/最高价格（默认 69 个，最多 1,400 个），加上 Spot、Curve 或 Bid-Ask 形状 |
| 你持有什么 | 仓位 NFT（可转让；只有 Raydium 受限发行方列表上的池子才会冻结，截至本次核对，xStocks 和 Backpack 代币不在该列表上） | 仓位 NFT（销毁它就会失去仓位） | 你的钱包拥有的仓位账户（不是 NFT） |
| 领取手续费 | 在减少流动性或关闭时支付；不会替你复投 | Harvest / Harvest All；不会替你复投 | 在仓位面板中领取；不会替你复投 |
| 额外奖励 | 每个池子最多 3 个奖励流，只发放给处于区间内的流动性 | 部分池子有代币奖励；在界面中标注 | 只在 “liquidity mining” 模式的池子中提供（limit-order 模式的池子没有） |
| 仓位租金 | 仓位账户在关闭时退还；第一个 tick 数组的租金不予退还 | ~0.0088 SOL，可退还；如果开启新的 tick 数组，~0.07 SOL，不予退还 | ~0.059 SOL，可退还；每个新的 bin 数组 ~0.075 SOL，不予退还 |
| TVL ≥ $1k 的同股票池（2026年11月20日 UTC） | 11 只股票共 13 个池子 | 8 只股票共 10 个池子 | 4 个池子（ANT、NVDA、SPCX、TSLA） |
| SoFinance 是否支持 | 是 | **部分池子** | 是 |

活跃的奖励流：在我们的快照中，下表中的同股票池在任何交易场所都没有活跃的奖励流。Raydium 最大的 SPCX/SPCXx 池子显示有一个已于 2026年6月结束的 RAY 奖励流。

还有两点值得了解。Orca 和 Loopscale 于 2026年10月宣布合并为一家名为 Formation 的公司；Orca 的常见问题说，Whirlpool 仓位、手续费和奖励均保持不变，任何人都不需要迁移或签署任何内容。Meteora 还运营一个较新的基于 tick 的产品 DLMM Pro，支持多区间 NFT 仓位；本指南介绍的是经典 DLMM，同股票池目前都在这里。

### 实时同股票池：一份快照

各交易场所上流动性至少 $20k、且至少有七天历史的最大同股票池。数据来自各交易场所的公开 API，时间为 **2026年11月20日 07:09–07:13 UTC**。“手续费 APR” 是池子平均值：最近 7 天的 LP 手续费（扣除协议份额后）÷ 当前 TVL × 365 ÷ 7。Raydium 和 Orca 的窗口是截至快照的过去 7 天；Meteora 的窗口是十一月 13–19 日这 7 个完整的 UTC 日。区间内范围较窄的仓位可能比池子平均值收取更多，超出区间的仓位则不收取任何手续费。各交易场所页面使用自己的方法，可能显示不同的数字。**这是过去的手续费，不是预测。手续费不保证**。

| 交易场所 | 池子 | 手续费档位 | TVL | 7d 交易量 | 7d 池子平均手续费 APR |
|---|---|---|---|---|---|
| Raydium | SPCX/SPCXx | 0.01% | $248,305 | $5.24M | 9.3% |
| Raydium | MSTR/MSTRx | 0.05% | $55,713 | $633k | 24.9% |
| Raydium | SPCX/SPCXx | 0.05% | $27,068 | $59.2k | 4.8% |
| Orca | NVDA/NVDAx | 0.04% 基础费率，adaptive | $154,414 | $4.38M | 55.5% |
| Orca | MSTR/MSTRx | 0.04% | $54,854 | $176k | 5.8% |
| Orca | NVDA/NVDAx | 0.02% 基础费率，adaptive | $35,605 | $988k | 27.3% |
| Meteora | TSLA/TSLAx | 0.01% 基础费率，bin step 1 | $45,805 | $746k | 7.7% |
| Meteora | NVDA/NVDAx | 0.01% 基础费率，bin step 1 | $43,857 | $4.80M | 51.7% |
| Meteora | SPCX/SPCXx | 0.01% 基础费率，bin step 1 | $29,221 | $643k | 12.9% |

新池子没有列入，因为它们还没有七天的历史。ANT/ANTx 池子在本次快照的前一天（2026年11月19日 17:08 UTC）在 Raydium 和 Meteora 上开设。

快照说明了什么：没有哪个交易场所在所有方面都是“最好”的。同一股票的交易量分散在不同的交易场所和手续费档位之间，而且变化很快。NVDA/NVDAx 最深的池子在 Orca，SPCX/SPCXx 在 Raydium，TSLA/TSLAx 在 Meteora。请看具体的池子，而不是交易场所。

## 哪个交易场所适合哪类 LP？

- **Raydium CLMM**：如果你想要最多的同股票配对选择和一个标准仓位 NFT，以及简单的下限/上限价格区间。
- **Orca Whirlpools**：如果你的股票最深的池子在那里（例如我们快照中的 NVDA/NVDAx），并且你喜欢 Orca 的区间工具和 Harvest All。SoFinance 只在其流动性池页面列出的 Whirlpool 中开设 Orca 仓位（同股票池中包括 NVDA/NVDAx）；其他 Orca 池子需要使用 Orca 自己的应用。
- **Meteora DLMM**：如果你想在区间内塑造流动性形状（Spot、Curve、Bid-Ask），或在多个 bin 上放置单边流动性。

你也可以把存入资金分散到多个交易场所。每个仓位单独管理。

## 风险：存入前请阅读

- **偏离（无常）损失**。如果两种代币之间的价格变动，你的仓位最终会持有更多相对下跌的那种代币。在非常窄的区间内，即使是同股票配对，这也可能很快发生。我们的[无常损失教程](/zh-hans/learn/impermanent-loss-on-same-stock-pools)有一个计算示例。
- **超出区间**。当价格离开你的区间时，你不收取交易手续费，并且只持有两种代币中的一种。
- **发行方与托管风险**。每个股票代币都是对其发行方的一项债权，受该发行方条款约束，而不是以你的名义持有的股票。发行方可以冻结代币账户、限制谁可以持有或赎回，以及暂停或更改代币。同股票配对的两边来自不同的发行方，所以你同时承担两者的风险。
- **交易时间与价格跳空**。标的股票按交易所时间交易，而代币全天候交易。周末消息和开盘跳空可能让一种代币先于另一种变动。
- **智能合约风险**。你依赖交易场所的程序（以及你使用的任何应用或路由）。审计可以降低这种风险，但不能消除它。
- **成本**。网络费、兑换成本、不可退还的租金以及薄池子上的价格影响，都会减少你最终保留的部分，尤其是小额存入时。
- **手续费不保证**。过去的交易量并不能说明未来的交易量。

## 常见问题

### 在 Solana 上提供流动性最简单的方式是什么？

在 Raydium、Orca 或 Meteora 上选择一个有真实流动性的池子，连接一个持有少量 SOL（用于手续费和租金）的自托管钱包，在一个价格区间内存入两种代币，然后签名。在观察区间如何表现的过程中，从小额开始。

### Raydium CLMM、Orca Whirlpools 和 Meteora DLMM 有什么区别？

Raydium CLMM 和 Orca Whirlpools 使用 tick，并给你一个仓位 NFT。Meteora DLMM 使用价格 bin，允许你在区间内塑造流动性形状（Spot、Curve 或 Bid-Ask），并用程序账户而不是 NFT 记录你的仓位。手续费档位、协议从手续费中抽取的份额以及租金成本也各不相同。

### Orca 有 xStocks 或同股票池吗？

有。2026年11月20日（UTC），Orca 上至少有八只股票的同股票 Whirlpool 流动性超过 $1,000，包括 NVDA/NVDAx、MSTR/MSTRx、HOOD/HOODx、GOOGL/GOOGLx、AMZN/AMZNx 和 SPCX/SPCXx。SoFinance 支持其中的 NVDA/NVDAx；其他池子需要使用 Orca 自己的应用。

### 开仓需要两种代币吗？

对于包含当前价格的区间，通常需要。如果价格位于区间的一侧边缘附近，你主要需要其中一种代币。完全高于或低于当前价格的区间只需要一种代币，但在价格进入区间之前不会收取手续费。

### 开仓需要多少 SOL？

足够支付网络费和租金即可。Orca 列出的可退还仓位租金约为 0.0088 SOL；Meteora DLMM 列出的约为 0.059 SOL，同样可退还。如果你的区间会开启新的 tick 数组或 bin 数组，两者都可能增加一笔不可退还的费用。Raydium 会在你签名前在界面上显示其租金。

### 交易手续费会自动复投吗？

在 Raydium、Orca 或 Meteora 上默认都不会。手续费在仓位中累积，直到你领取（collect、harvest 或 claim）或关闭仓位。

### 价格离开我的区间时会怎样？

仓位停止收取交易手续费，并且只持有两种代币中的一种。如果价格回到区间内，它会重新开始收取。否则，你可以关闭它并开设新的区间。

### 同股票池会亏损吗？

会。两种代币的价格可能相互偏离，发行方可能冻结或限制代币，成本也可能超过你收取的手续费。手续费不保证。

## SoFinance 的位置

SoFinance 是一个自托管工具，用于 Solana 上 Raydium CLMM、Meteora DLMM 和部分 Orca Whirlpools 以及 Robinhood Chain 上 Uniswap v4 的同股票仓位。你可以用单一代币开仓，查看基于近期手续费数据的建议区间，并在自己的钱包中签名。仓位始终是标准的 Raydium、Meteora 或 Orca 仓位，所以你也可以直接在该交易场所上管理它。我们只在替你兑换代币时收取 0.10%；参见[定价（英文）](/fees)。完整的池子列表在[流动性池页面](/zh-hans/pools)。

相关阅读：[仓位超出区间时怎么办](/zh-hans/blog/lp-position-out-of-range)、[如何在 Raydium 和 Meteora 上复投 LP 交易手续费](/zh-hans/blog/compound-lp-trading-fees-raydium-meteora)、[同股票池与股票/USDC 池](/zh-hans/blog/same-stock-pool-vs-stock-usdc-pool)、[xStocks 乘数详解](/zh-hans/blog/xstocks-multiplier-explained)和 [Uniswap v4 上的 Robinhood Chain 股票 LP](/zh-hans/blog/robinhood-chain-stock-lp-uniswap-v4)。

[查看这个池子的手续费估算 →](/zh-hans/pools/tsla-tslax?utm_source=blog&utm_medium=cta&utm_content=how-to-provide-liquidity-raydium-orca-meteora)

---

*数据和文档核对于 2026年11月20日（UTC）。池子数据每分钟都在变化。不构成财务建议。手续费不保证。*
