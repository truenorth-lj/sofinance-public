---
title: "零绩效费、无金库、无额外合约：SoFinance 与同类产品的比较"
description: "SoFinance 与自动化 LP 管理工具和智能体的事实比较：绩效费、其他协议费、托管、额外合约层、投票与自动再平衡。"
datePublished: "2026-11-13"
dateModified: "2026-11-14"
sourceSlug: "competitor-comparison"
sourceDateModified: "2026-11-14"
hero:
  src: /blog/competitor-comparison/comparison-table.png
  alt: "SoFinance、Circuit、Kamino Liquidity、HawkFi、Steer Smart Pools、Beefy CLM 和 Gamma 在费用、托管和自动再平衡方面的比较表"
---

自动化集中流动性产品通常会做两件我们不做的事：对仓位收取的交易手续费抽取绩效费，以及把你的存入资金放进它们自己的金库或程序中。本文把 SoFinance 与人们想让别人代管区间时常用的六个产品进行比较：Circuit 的 Uniswap LP 智能体、Kamino Liquidity、HawkFi、Steer Smart Pools、Beefy CLM 和 Gamma Automated。

我们希望这个比较是公平的。其中一些产品会自动再平衡；我们不会。其中的 Circuit 目前也不收取协议费，并且不汇集存入资金。下表使用各项目自己的公开文档，核对时间为 2026年11月13日（UTC）。某个数字没有公布时，我们会明确说明。这不是排名，也不是建议使用或回避任何产品。

## SoFinance 是什么

SoFinance 是一个自托管工具，用于在 Solana（Raydium CLMM 和 Meteora）和 Robinhood Chain（Uniswap v4）上开设和管理同股票流动性仓位，例如一个封装代币及其未封装的配对代币。你连接自己的钱包，查看预览，然后签名。仓位是该钱包中的一个标准仓位 NFT。如果本网站下线，Raydium 仓位仍然可以通过 Raydium 管理。我们从不托管你的密钥或代币，也不运营基金或汇集资金的金库。

我们不部署 SoFinance 链上程序。你签署的交易调用的是底层交易场所，即 Raydium、Meteora、Uniswap v4，需要兑换时，还会调用 Jupiter 等路由。没有 SoFinance 代币，没有 gauge，也没有投票。

我们也不会自动再平衡。如果价格离开你的区间，在价格回来或你关闭或重新开仓之前，该仓位不收取交易手续费。这是这种模式的真实成本，也正是自动化管理工具主要想替你承担的事。

## 我们如何建议区间（这不是一个管理仓位的 AI）

在 Solana 上，应用会围绕当前价格为四种固定预设评分，即 Micro、Tight（±0.05%）、Standard（±0.3%）和 Wide（±1%），使用最近七天的交易量以及当前每个价格附近的流动性分布。它会针对你输入的金额，突出显示估算手续费 APR 最高的预设；分数相同时选择更宽的区间。你可以选择其他预设，或输入自定义区间。该估算假设近期的交易量和价格表现与最近一段时间相似，只计算价格处于区间内时的手续费，并且不考虑无常损失和你的交易成本。这不是预测。手续费不保证。

这是基于近期手续费数据的建议，而不是一个自创定制区间或之后移动仓位的模型。另外，AI 助手可以使用我们的 MCP 服务器列出 Solana 同股票池，并准备一笔未签名、已模拟的交易。仍须由你的钱包签名。Robinhood Chain 池子不能通过该服务器使用，也不会有任何交易代你签名。

## 费用：零绩效费，但并非不收任何费用

我们不对复投或你收取的交易手续费抽取绩效费。我们确实收取 10 个基点（0.10%）的协议费，并且只在替你进行兑换时收取。

- 在 Solana 上开仓或追加仓位：按你存入资金中被兑换部分的 10 bps 收取，以你存入的代币支付。直接存入、无需兑换的部分不收费。
- 复投 Raydium 或 Meteora 仓位：按为再平衡而兑换的已领取代币的 10 bps 收取。如果不需要兑换，就没有费用。目前不为 Robinhood Chain 仓位提供一键复投。
- 在 Solana 上提取为 USDC 或其他单一代币：按被转换代币的 10 bps 收取。
- 以两种原始池子代币提取：0。
- 在 Robinhood Chain 上开仓：当你存入资金的一部分被兑换时，按兑换返回代币的 10 bps 收取。如果没有兑换，就没有费用。
- 在 Robinhood Chain 上关闭仓位：0。你会收到两种池子代币。

签名前，预览会显示协议费。你还需要支付网络费（SOL 或 ETH）以及交易场所通常的兑换成本。我们可能会调整协议费；任何调整都会提前公布，并在预览中显示。详情：[手续费（英文）](/docs/fees)和[条款（英文）](/terms)。

## 比较表

下列数据来自各项目的公开文档，核对时间为 2026年11月13日（UTC）。“未说明”表示我们找不到单一的公开费率。第三方 gas、池子交易手续费和滑点在每个交易场所都适用，不在每个单元格中重复。

| | 绩效费 | 其他协议费 | 资金存放位置 | 额外合约或签名层 | 自动再平衡 | 投票 / gauge |
| --- | --- | --- | --- | --- | --- | --- |
| **SoFinance** | 你收取的交易手续费的 **0%** | 只在我们替你兑换时收取 **0.10%**。以两种池子代币退出：**0** | 你的钱包。标准仓位 NFT。没有 SoFinance 金库 | 没有 SoFinance 程序。你直接与 Raydium、Meteora 或 Uniswap v4 交互 | **否**。我们根据 7 天手续费数据建议一个预设；由你选择并签名 | 无。没有 SoFinance 代币、gauge 或投票 |
| **Circuit**（Robinhood Chain 上的 Uniswap LP 智能体） | **目前为 0%**。文档称当前条款对未来费用不作任何承诺 | Circuit 目前不收取协议费。可能产生 gas、交易、路由及其他第三方费用 | 仓位存放在你在 Circuit 中持有的钱包里。资金不汇集。签名密钥保存在 Circuit 的硬件安全区中；签名遵循经通行密钥签署的许可。你可以导出密钥 | Circuit 的执行与签名基础设施，而不是汇集资金的 LP 金库 | **是**。每 15 分钟按每美元 USDG 奖励对股票代币池排名，持有前四名（或你选择的池子），价格离开区间后重新居中 | 运行智能体不需要。未说明是 gauge 投票产品 |
| **Kamino Liquidity** | 是，按自动复投的手续费和奖励所产生的利润收取。**费率因金库而异**（没有单一的官方百分比） | 可能收取存入和提取费，同样因金库而异 | 存入资金进入 Kamino 流动性金库（汇集） | 是。Kamino 金库程序 | **是**。金库管理并再平衡底层 DEX 仓位 | 存入不需要。Kamino 有代币和治理。金库管理者可以更改费率 |
| **HawkFi** | 按“仅盈利部分”的 **8%** 收取，不按初始存入资金收取（HawkFi 常见问题的措辞） | 存入、提取和自动化费用均为 **0%** | 仓位通过 HawkFi 的程序处理。产品钱包是程序派生地址，根据 HawkFi 常见问题，无法导出 | 是。HawkFi 智能合约 / PDA 钱包 | **是**，根据你设定的目标价格或条件 | 开仓不需要。HawkFi 运行积分计划；这与 gauge 投票是分开的 |
| **Steer Smart Pools** | 已收取手续费的 **15%**，由策略师、Steer Protocol 和 Steer 节点分配 | 没有前期费用或管理费 | 存入资金进入 Steer 智能池合约。Steer 称该产品为非托管 | 是。Steer 策略 / 智能池合约，覆盖多条链和多个 DEX | **是**。自动化的多仓位流动性管理 | 存入不需要 |
| **Beefy CLM** | 上限为产品所收取交易手续费的 **9.5%**，由 $BIFI 治理参与者、金库、创建者和收割调用者分配 | 对存入时不进行收割的金库，偶尔收取最高 0.1% 的提取费。Beefy ZAP V2：0.05%。单边存入可能收取不平衡兑换费，上限为池子手续费的一半 | 汇集。存入者获得 ERC-20 份额代币（cow / reward cow / moo 代币） | 是。Beefy 的 CLM 合约（2024 年由 Zellic、Cyfrin、Certora 和 Sherlock 审计） | **是**。收割会领取手续费并重置仓位 | 存入不需要。部分绩效费支付给参与 Beefy 治理激励的 $BIFI 持有者 |
| **Gamma Automated** | 金库所收取手续费的 **14–20%**，取决于具体金库。Gamma 的常见问题把这称为管理费 | 该常见问题未说明 Gamma 的其他费率。没有存入或提取上限 | 汇集的 Gamma 金库。Gamma 表示它不控制用户资金，用户可以提取 | 是。Gamma 金库合约 | **是**。Gamma 替你再平衡和复投 | 存入不需要 |

![SoFinance 与六个自动化 LP 产品的比较表](/blog/competitor-comparison/comparison-table.png)

## 如何解读最接近的比较

**在 Robinhood Chain 股票代币池上，Circuit 是最接近的产品**，也是“零绩效费”这一说法并非独有的地方。2026年11月12日（UTC），Circuit 发布了一个 Uniswap LP 智能体，它每 15 分钟按每美元 USDG 奖励对 Robinhood Chain 上的股票代币配对排名，持有前四名，让每个区间保持在价格上，并允许你随时提取。Circuit 的文档称，它目前不收取任何费用，不汇集任何资金，并把每个智能体的仓位保存在你在 Circuit 中持有的钱包里。

真正的差异在于控制权，而不在于我们编造的某项费用。Circuit 是一个智能体：价格离开区间时，它可以让仓位重新居中，并且可以运行在一个签名密钥位于 Circuit 硬件安全区中的钱包上，依据你批准的许可运作（包括最长一小时的自动批准窗口）。SoFinance 是一个工具：我们建议一个区间，之后不会移动它，每笔交易都在你自己的钱包中签名（例如 Phantom 或同类钱包）。我们在替你兑换时还会收取 0.10%，而 Circuit 目前不收这笔费用。Circuit 的条款对未来费用不作任何承诺；本文也不应作出承诺。

**Kamino、HawkFi、Steer、Beefy 和 Gamma 是金库式或程序式的管理工具**。它们的设计目的是自动复投和自动再平衡。作为交换，它们从仓位收取的手续费中抽取明确的比例，HawkFi 为 8%，Steer 为 15%，Beefy CLM 最高 9.5%，Gamma 为已收取手续费的 14–20%，Kamino Liquidity 则是因金库而异的绩效费；你的存入资金存放在它们的金库或程序中，而不是作为只有你的钱包才能控制的仓位 NFT。如果你希望有人替你移动区间，这可能是合适的取舍。它与 SoFinance 是不同的产品。

我们也查看了 Meteora 的旧版 Dynamic Vault。它的开发者文档规定，对策略的正向增值收取 5% 的绩效费，以金库 LP 代币的形式铸造。该程序是单资产金库，不是同股票集中流动性工具，因此没有作为表中的主要一行。Arrakis 是知名的 EVM 流动性管理工具，但我们找不到一个愿意引用的、当前官方的单一绩效费率，所以宁可不列，也不去猜测。

## 我们无法消除的风险

自托管不等于没有风险。使用 SoFinance，你仍然承担：

- **池子与区间风险**。集中仓位只在池子价格处于你的区间内时收取交易手续费。超出区间时，它不收取任何手续费，并以两种代币中的一种持有，直到你采取行动。我们不会替你移动区间。
- **无常损失**。相对价格可能变动，即使计入手续费，仓位的价值也可能低于单纯持有两种代币。
- **底层协议风险**。Raydium、Meteora、Uniswap v4（包括 hook）、Jupiter、代币程序以及相关网络可能出现漏洞、暂停、升级或故障。我们没有在它们之上额外加一层 SoFinance 合约，但也无法消除它们的风险。
- **代币与发行方风险**。代币化股票依赖其发行方和托管机构。它们可能无法追踪标的股票，可能被冻结或限制，并且可能在标的市场休市时交易。
- **我们的软件与费用风险**。我们的界面可能存在漏洞。进行兑换时收取的 0.10% 协议费是真实成本。网络费和交易场所的兑换成本同样适用。

应用中的估算手续费 APR 数据来自近期数据（池子层面为 24 小时；Solana 区间建议为 7 天）。手续费不保证。参见[风险说明](/zh-hans/docs/risks)和[手续费 APR](/zh-hans/docs/fee-apr)。

## 本文不是什么

本文不承诺一个自托管、不再平衡的仓位会比托管金库收取更多交易手续费。自动化有成本，也有它的作用。本文不是在说 Circuit 或其他任何产品不安全。本文不代表与上述任何交易场所或管理工具存在合作关系。本文也不构成税务、法律或投资建议。请阅读各项目的文档，并在签名前阅读交易预览。

如果你希望仓位在自己的钱包里、区间由自己选择，并且你收取的交易手续费不被抽成，这正是我们打造的产品。建议的区间是基于七天手续费数据的起点。签名权在你手中。

## 资料来源

第三方资料均为英文。

- SoFinance：[手续费（英文）](/docs/fees)、[安全与非托管](/zh-hans/docs/security)、[风险说明](/zh-hans/docs/risks)、[手续费 APR](/zh-hans/docs/fee-apr)、[条款（英文）](/terms)
- Circuit：[Support / pricing](https://docs.circuit.org/support)、[Agentic investing](https://circuit.org/articles/agentic-investing)、[SPY Spoke LP agent](https://app.circuit.org/agents/88e94280-2cf7-406e-b8f5-347718d90a5f)、[公告帖子，2026年11月12日（UTC）](https://x.com/CircuitAI/status/2120960338787176663)
- Kamino Liquidity：[Fees](https://docs.kamino.com/liquidity/fees)
- HawkFi：[FAQs](https://hawkfi.gitbook.io/whitepaper/guides-and-support/faqs)
- Steer：[Smart Pools](https://docs.steer.finance/flagship-apps/smart-pools/)
- Beefy CLM：[CLM](https://docs.beefy.finance/beefy-products/clm)、[Fees breakdown](https://docs.beefy.finance/ecosystem/beefy-bulletins/beefy-finance-fees-breakdown)
- Gamma：[Using Gamma](https://docs.gamma.xyz/gamma/lp-vaults/faq/using_gamma)
- Meteora Dynamic Vault（仅提及）：[Developer guide](https://docs.meteora.ag/developer-guides/dynamic-vault)、[Formulas](https://docs.meteora.ag/legacy-products/dynamic-vault/formulas)
