---
title: "Anthropic（$ANT）收于纪录高位 $157.05，xStocks 与 Frax 扩展 24/7 代币化股票池"
description: "Anthropic（$ANT）于 2026年12月24日收于纪录 $157.05。比较 ANTx/ANT 的稳定币配对与 Solana 同股票 LP 数据。"
datePublished: "2026-12-25"
dateModified: "2026-12-25"
sourceSlug: "anthropic-ant-record-close-xstocks-frxusd-same-stock-lp"
sourceDateModified: "2026-12-25"
hero:
  src: /blog/anthropic-ant-record-close-xstocks-frxusd-same-stock-lp/card.png
  alt: "$ANT 创收盘纪录 — 代币化池子从不休市。Anthropic 在圣诞前收于 $157.05（+2.71%）。Solana ANTx/ANT 如何 24/7 继续交易。Market & shut，24/7 onchain，25 Dec 2026 UTC。传统市场，Nasdaq：$ANT：$157.05，+2.71%（$152.91 至 $157.05）；盘中 ATH $161.87；Dec 1-24 每日收盘；Wall St 于 25 Dec 休市；此前 ATH $155.07。来源：Yahoo Finance / StatMuse，Nov 30-Dec 24 MTD：+47.5%。同股票池，Solana，Raydium CLMM 1 bps：ANTx / ANT，@xStocksFi x @Backpack，两边都追踪 $ANT。最佳区间估算手续费 APR（7D）23.6%，Micro 区间 1.0000-1.0004，18-25 Dec UTC，经 MCP。24h 交易量 $135.3K（TVL 的 4.5x），7D 交易量 $729.4K（TVL 的 24.0x），池子 TVL $30.3K（24h APR 20.7%）。7D 预设，公开 MCP（无需 token）：Micro 23.6%，Tight 17.0%，Standard 4.4%，Wide 1.6%。24 Dec：@xStocksFi x @fraxfinance 在 ETH 上增加 ANTx/frxUSD。持有股票。收取手续费。sofinancelab.xyz/app/ai。不是预测。手续费不保证。"
cta:
  href: /pools/spcx-spcxx-raydium-1bps?amount=100&preset=tight
  label: "预览排名靠前的同股票池"
  note: "单一代币存入，无绩效费，退出不收取费用。"
---

在 **24 December 2026**，**Anthropic（$ANT）** 收于纪录高位 **$157.05**（较 Wednesday 的 $152.91 收盘上涨 +2.71%；盘中高点 **$161.87**），当时美国市场因圣诞假期提前于 18:00 UTC 收盘。传统交易所在 25 December 休市期间，代币化股票场所继续全天候交易。

## 关键市场变动（已核对 24–25 Dec 2026 UTC）

- **23 Dec 收盘：** $152.91（此前纪录收盘：18 Dec 的 $155.07）
- **24 Dec 开盘 / 最高 / 最低 / 收盘：** $154.90 / **$161.87** / $154.52 / **$157.05**（+$4.14，+2.71%）
- **盘后（24 Dec 21:59 UTC）：** $157.88（+0.53%）
- **月初至今：** +47.5%（Nov 30–Dec 24，据 StatMuse）
- **来源：** StatMuse Money、Yahoo Finance / FourWeekMBA、StockQuote、StockAnalysis。

## Ethereum 上新的稳定币配对池：xStocks × Frax

在 **24 December 2026 12:31 UTC**，**@xStocksFi** 宣布与 **@fraxfinance** 在 **@metricxyz** 上推出六个与 **frxUSD** 配对的代币化股票池（由 **@flowdesk_co** 策划）：**NVDAx、TSLAx、SPYx、CRCLx、SPCXx 和 ANTx**。

这凸显了代币化股票流动性提供者面临的核心设计取舍：

- **稳定币配对池（例如 `ANTx/frxUSD`）：** 你从方向性的美元交易中收取兑换手续费，但当股票大幅波动时（例如 $ANT 月初至今上涨 +47.5%），你承担完整的股票相对美元偏离和无常损失。
- **同股票池（例如 Solana 上的 `ANTx/ANT`）：** 两边都追踪来自两家发行方（**xStocks** 和 **Backpack Securities**）的同一标的股票。价格比值在 1.00 附近徘徊，在保持股票敞口的同时，LP 从两种包装之间的套利中收取交易手续费。

## Solana 上实时 `ANTx/ANT` 池子数据（25 Dec 2026 UTC）

数据取自 Raydium CLMM API v3 和 SoFinance 的公开 MCP（`https://sofinancelab.xyz/api/mcp`，无需 token）：

| 指标 | ANTx/ANT（Raydium CLMM，1 bps） |
| --- | --- |
| 池子地址 | `4ucRRukotNEH4egVhR3xyQ7biLs5YWzNuCJwbas2TCpr` |
| TVL | $30,327 |
| 24h 交易量 / 手续费 | $135,300（TVL 的 4.5×） / $17.20 |
| 7d 交易量 / 手续费 | $729,351 / $88.52 |
| Raydium 池子 APR（24h / 7d） | 20.7% / 8.76% |
| 最佳区间估算手续费 APR（7d，18–25 Dec UTC） | **23.61%**（Micro：`1.0000–1.0004`，47.8% 在区间内） |

### 全部 7 天区间预设（经 `pool_get_range_apr`）

- **Micro（`1.0000–1.0004`）：** 23.61% 估算手续费 APR（47.8% 区间内交易量）
- **Tight（`0.9997–1.0007`）：** 16.99% 估算手续费 APR（84.8% 区间内交易量）
- **Standard（`0.9972–1.0032`）：** 4.37% 估算手续费 APR（99.5% 区间内交易量）
- **Wide（`0.9901–1.0102`）：** 1.62% 估算手续费 APR（100% 区间内交易量）

## 通过浏览器或公开 MCP 查看实时池子

- 浏览实时同股票池（浏览无需钱包）：[sofinancelab.xyz/pools（英文）](https://sofinancelab.xyz/pools)
- 将你的 AI 智能体连接到公开的 SoFinance MCP（`pools_list`、`pool_get_range_apr` — 读取无需 token）：[sofinancelab.xyz/app/ai（英文）](https://sofinancelab.xyz/app/ai)

*不是预测。不构成财务建议。池子手续费 APR 估算反映标注窗口内的历史兑换交易量。手续费不保证，代币化股票带有发行方、冻结权限、智能合约和超出区间风险。*
