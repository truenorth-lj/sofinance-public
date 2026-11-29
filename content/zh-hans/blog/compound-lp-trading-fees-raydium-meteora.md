---
title: "如何在 Raydium CLMM 和 Meteora DLMM 上复投 LP 交易手续费"
description: "Raydium CLMM 和 Meteora DLMM 不会替你复投交易手续费。分步介绍集中流动性仓位的复投方式、成本和适用时机。"
datePublished: "2026-11-21"
dateModified: "2026-11-21"
sourceSlug: "compound-lp-trading-fees-raydium-meteora"
sourceDateModified: "2026-11-21"
hero:
  src: /blog/compound-lp-trading-fees-raydium-meteora/hero.png
  alt: "在 Raydium 或 Meteora 上复投集中流动性仓位的三步示意图：收取交易手续费，兑换为合适的代币比例，加回同一区间"
faq:
  - question: "Raydium 会自动复投 CLMM 手续费吗？"
    answer: "不会。Raydium 的文档说明，CLMM 手续费在仓位上累积，不会自动复投。你需要自己领取并加回去，或者使用一个为你构建这些步骤的工具。"
  - question: "Meteora DLMM 会自动复投手续费吗？"
    answer: "不会。Meteora 的文档说明，手续费和奖励不会自动复投为流动性；在你领取之前，它们一直处于可领取状态。"
  - question: "如何手动复投集中流动性仓位的手续费？"
    answer: "领取手续费，兑换其中一部分，让两种代币符合你的区间在当前价格下所需的比例，然后把这些流动性加回同一个仓位。这些操作需要钱包授权；界面可能会把它们合并成更少的交易。"
  - question: "复投会改变我的价格区间吗？"
    answer: "不会。复投是向你已有的区间追加流动性。更改区间是另一项管理操作，不属于复投。一些交易场所的界面也支持调整仓位大小或重新分布仓位。"
  - question: "超出区间的仓位可以复投吗？"
    answer: "超出区间的仓位不会收取新的交易手续费，所以几乎没有可复投的。它之前收取的手续费仍然可以领取，但向价格不在其中的区间追加流动性，在价格回来之前不会收取手续费。"
  - question: "应该多久复投一次？"
    answer: "只有当你加回去的手续费相对于网络费和兑换成本足够大时才值得。对于小仓位，这可能意味着很少复投。Raydium 自己的文档提到，对于较大的仓位，每周或每月领取一次通常就足够了。"
  - question: "SoFinance 复投收费多少？"
    answer: "SoFinance 只对已领取手续费中为匹配区间代币比例而兑换的部分收取 0.10%。如果不需要兑换，就没有 SoFinance 费用。你还需要支付正常的 Solana 网络费。"
  - question: "可以用 SoFinance 复投 Robinhood Chain 仓位吗？"
    answer: "目前不可以。一键复投适用于 Solana 上的 Raydium 和 Meteora 仓位。Uniswap v4 上的 Robinhood Chain 仓位可以随时关闭，关闭时会返还两种池子代币以及已收取的手续费。"
---

集中流动性仓位收取交易手续费后，这些手续费不会自己重新投入使用。在 Raydium CLMM 和 Meteora DLMM 上，它们都停留在仓位中，处于可领取状态，直到你对它们采取行动。“复投”是指把这些已收取的手续费加回同一个仓位，让它们也成为流动性。

本文介绍复投在每个交易场所如何运作、成本是多少，以及什么时候值得做。我们在 2026年11月21日（UTC）核对了 Raydium 和 Meteora 的文档。

**披露**：我们打造了 SoFinance，它为 Raydium 和 Meteora 仓位提供一键复投。我们先介绍手动方式，因为无论哪种方式，步骤都是一样的。

## 默认情况下，手续费只会被收取，不会被复投

两个交易场所对此都有明确说明。

- **Raydium CLMM**：仓位以两种池子代币收取兑换手续费，Raydium 的文档说这些手续费“在仓位上累积，不会自动复投”。Raydium 的指南说，要手动复投，你需要“领取手续费，必要时重新平衡两种代币，然后增加仓位的流动性”。
- **Meteora DLMM**：“手续费和奖励不会自动复投为流动性；在你领取之前，它们一直处于可领取状态。”

所以无论一个池子显示多少手续费 APR，只有把手续费加回去，你的仓位才会因手续费而增长。手续费 APR 数据（包括我们的）都是在标明的时间窗口内的简单估算；它们不假设复投。

## 复投如何运作，分步说明

### 1. 领取手续费

在 Raydium 上，从 portfolio 页面打开仓位，使用 “Collect fees”。在底层，这是一次流动性为零的 decrease-liquidity 调用，它把应得的手续费发送到你的钱包，而不改变仓位的大小。在 Meteora 上，领取仓位的待领取手续费。

现在你的钱包里有少量的两种池子代币。在 TSLA/TSLAx 这样的同股票池中，就是一些 TSLA 和一些 TSLAx。

### 2. 匹配区间所需的比例

集中区间需要两种代币保持特定的比例，这个比例取决于当前价格位于区间内的什么位置。对于大致对称的 CLMM 区间，在中间附近两种代币的价值可能接近各占一半，在边缘附近则主要是一种代币。对于 DLMM，分配还取决于所选的 bin 分布。你领取的手续费通常不是这个精确的比例，所以你需要把一种代币的一部分兑换成另一种。

### 3. 把流动性加回同一个仓位

增加同一个仓位的流动性（Raydium），或向同样的 bin 添加流动性（Meteora）。区间不变。仓位现在稍大了一点，之后收取的手续费基于更大的金额。

## 复投的成本

每一步都可能产生成本：

- **网络费**。在 Solana 上，每笔交易都要支付一笔以 SOL 计的小额费用；网络拥堵时如果加上优先费，费用会更高。
- **兑换成本**。第 2 步要支付兑换场所的手续费和一定的价格影响。对于同股票配对，兑换发生在同一股票的两个版本之间，因此通常很便宜，但并非没有成本。
- **工具费用**。如果由工具为你完成这些步骤，请查看它的收费。SoFinance 只对已领取手续费中为匹配比例而兑换的部分收取 0.10%。如果不需要兑换，就没有 SoFinance 费用。参见[定价（英文）](/fees)。

由于这些成本中有一部分是每笔交易固定的，复投很小的金额可能得不偿失。Raydium 的文档也提出了同样的观点：等到待领取金额相对于交易费有意义时再操作。

## 什么时候值得复投

- **仓位处于区间内**。向价格不在其中的区间追加的流动性，在价格回来之前不会收取任何手续费。参见[LP 仓位超出区间](/zh-hans/blog/lp-position-out-of-range)。
- **手续费相对于成本足够大**。更大的仓位或更活跃的池子在两次复投之间会收取更多手续费。
- **你打算留在同一个区间**。如果你即将关闭并重新开仓，先复投只会多一笔交易。

随着时间推移，复投能增加多少，取决于仓位收取了多少手续费，而这又取决于交易量、你的区间、你的流动性份额以及处于区间内的时间。这些都无法预测。手续费不保证。

## SoFinance 中的一键复投

在 Solana 上，SoFinance 为 Raydium CLMM 和 Meteora DLMM 仓位把这三个步骤整合成一个流程：

1. 打开 [Portfolio（英文）](/app/portfolio)，选择一个处于区间内、有已收取手续费的仓位。
2. 选择 Compound。预览会显示正在领取的手续费、任何兑换、对兑换部分收取的 0.10% 费用以及网络费。
3. 在你自己的钱包中签名。手续费回到同一个仓位，区间保持不变。

SoFinance 从不持有你的代币，仓位始终是标准的 Raydium 或 Meteora 仓位，你也可以直接在交易场所上管理它。目前 Robinhood Chain 仓位不支持复投；它们可以随时关闭，关闭时会返还两种池子代币以及已收取的手续费。

你也可以让 AI 助手通过我们的 [MCP 服务器（英文）](/app/ai)为 Raydium 仓位准备复投。它会准备一笔未签名、已模拟的交易；仍须由你的钱包签名。

要找一个池子开始，请查看[流动性池页面](/zh-hans/pools)，例如 [Raydium CLMM 上的 SPCXx / SPCX（1 bps）](/zh-hans/pools/spcx-spcxx-raydium-1bps)、[Raydium CLMM 上的 MSTRx / MSTR](/zh-hans/pools/mstr-mstrx)或 [Meteora DLMM 上的 NVDAx / NVDA](/zh-hans/pools/nvda-nvdax-meteora)。每个池子页面都会显示在最佳区间存入 $1,000 时的 7 天估算手续费 APR。非价格预测。手续费不保证。

## 常见问题

### Raydium 会自动复投 CLMM 手续费吗？

不会。Raydium 的文档说明，CLMM 手续费在仓位上累积，不会自动复投。你需要自己领取并加回去，或者使用一个为你构建这些步骤的工具。

### Meteora DLMM 会自动复投手续费吗？

不会。Meteora 的文档说明，手续费和奖励不会自动复投为流动性；在你领取之前，它们一直处于可领取状态。

### 如何手动复投集中流动性仓位的手续费？

领取手续费，兑换其中一部分，让两种代币符合你的区间在当前价格下所需的比例，然后把这些流动性加回同一个仓位。这些操作需要钱包授权；界面可能会把它们合并成更少的交易。

### 复投会改变我的价格区间吗？

不会。复投是向你已有的区间追加流动性。更改区间是另一项管理操作，不属于复投。一些交易场所的界面也支持调整仓位大小或重新分布仓位。

### 超出区间的仓位可以复投吗？

超出区间的仓位不会收取新的交易手续费，所以几乎没有可复投的。它之前收取的手续费仍然可以领取，但向价格不在其中的区间追加流动性，在价格回来之前不会收取手续费。

### 应该多久复投一次？

只有当你加回去的手续费相对于网络费和兑换成本足够大时才值得。对于小仓位，这可能意味着很少复投。Raydium 自己的文档提到，对于较大的仓位，每周或每月领取一次通常就足够了。

### SoFinance 复投收费多少？

SoFinance 只对已领取手续费中为匹配区间代币比例而兑换的部分收取 0.10%。如果不需要兑换，就没有 SoFinance 费用。你还需要支付正常的 Solana 网络费。

### 可以用 SoFinance 复投 Robinhood Chain 仓位吗？

目前不可以。一键复投适用于 Solana 上的 Raydium 和 Meteora 仓位。Uniswap v4 上的 Robinhood Chain 仓位可以随时关闭，关闭时会返还两种池子代币以及已收取的手续费。

## 资料来源

以下第三方资料均为英文。

- Raydium 文档：[Add or remove liquidity](https://docs.raydium.io/user-flows/add-remove-liquidity)、[CLMM instructions](https://docs.raydium.io/products/clmm/instructions) 和 [Estimating CLMM APR](https://docs.raydium.io/algorithms/clmm-apr)
- Meteora 文档：[DLMM Dynamic Positions](https://docs.meteora.ag/core-products/dlmm/dynamic-positions)
- SoFinance：[定价（英文）](/fees)、[手续费 APR](/zh-hans/docs/fee-apr) 和[风险说明](/zh-hans/docs/risks)

---

*文档核对于 2026年11月21日（UTC）。提供流动性可能亏损。不构成财务建议。手续费不保证。*
