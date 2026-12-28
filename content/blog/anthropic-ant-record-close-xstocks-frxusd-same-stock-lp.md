---
title: "Anthropic ($ANT) Hits Record Close $157.05 as xStocks and Frax Expand 24/7 Tokenized-Stock Pools"
description: "Anthropic ($ANT) closed at a record $157.05 on 24 Dec 2026 while xStocks and Frax launched frxUSD pools on Ethereum. Compare stablecoin-paired vs same-stock Solana LP data for ANTx/ANT."
datePublished: "2026-12-25"
dateModified: "2026-12-25"
slug: anthropic-ant-record-close-xstocks-frxusd-same-stock-lp
canonical: https://sofinancelab.xyz/blog/anthropic-ant-record-close-xstocks-frxusd-same-stock-lp
hero:
  src: /blog/anthropic-ant-record-close-xstocks-frxusd-same-stock-lp/card.png
  alt: "$ANT hits record close — tokenized pools never close. Anthropic closed at $157.05 (+2.71%) before Christmas. Here is how Solana ANTx/ANT keeps trading 24/7. Market & shut, 24/7 onchain, 25 Dec 2026 UTC. Traditional market, Nasdaq: $ANT: $157.05, +2.71% ($152.91 to $157.05); intraday ATH $161.87; Dec 1-24 daily closes; Wall St closed 25 Dec; prior ATH $155.07. Source: Yahoo Finance / StatMuse, Nov 30-Dec 24 MTD: +47.5%. Same-stock pool, Solana, Raydium CLMM 1 bps: ANTx / ANT, @xStocksFi x @Backpack, both sides track $ANT. Best-range est. fee APR (7D) 23.6%, Micro range 1.0000-1.0004, 18-25 Dec UTC via MCP. 24h volume $135.3K (4.5x TVL), 7D volume $729.4K (24.0x TVL), pool TVL $30.3K (24h APR 20.7%). 7D presets, public MCP (no token needed): Micro 23.6%, Tight 17.0%, Standard 4.4%, Wide 1.6%. 24 Dec: @xStocksFi x @fraxfinance added ANTx/frxUSD on ETH. Hold the stock. Collect the fees. sofinancelab.xyz/app/ai. Not a prediction. Fees not guaranteed."
cta:
  href: /pools/spcx-spcxx-raydium-1bps?amount=100&preset=tight
  label: "Preview the top same-stock pool"
  note: "Single-token deposit, no performance fee, free exit."
---

On **24 December 2026**, **Anthropic ($ANT)** closed at a record **$157.05** (+2.71% from Wednesday's $152.91 close; intraday high **$161.87**) before the early 18:00 UTC US market close ahead of the Christmas holiday. While traditional exchanges are shut on 25 December, tokenized-stock venues continue trading around the clock.

## Key Market Move (Verified 24–25 Dec 2026 UTC)

- **23 Dec close:** $152.91 (prior record close: $155.07 on 18 Dec)
- **24 Dec open / high / low / close:** $154.90 / **$161.87** / $154.52 / **$157.05** (+$4.14, +2.71%)
- **After-hours (24 Dec 21:59 UTC):** $157.88 (+0.53%)
- **Month-to-date:** +47.5% (Nov 30–Dec 24 per StatMuse)
- **Sources:** StatMuse Money, Yahoo Finance / FourWeekMBA, StockQuote, StockAnalysis.

## New Stablecoin-Paired Pools on Ethereum: xStocks × Frax

On **24 December 2026 at 12:31 UTC**, **@xStocksFi** announced six tokenized-stock pools paired against **frxUSD** with **@fraxfinance** on **@metricxyz** (curated by **@flowdesk_co**): **NVDAx, TSLAx, SPYx, CRCLx, SPCXx, and ANTx**.

This highlights the core design tradeoff facing tokenized-stock liquidity providers:

- **Stablecoin-paired pools (e.g., `ANTx/frxUSD`):** You collect swap fees from directional dollar trading, but carry full stock-vs-dollar divergence and impermanent loss when the equity moves sharply (like $ANT jumping +47.5% MTD).
- **Same-stock pools (e.g., `ANTx/ANT` on Solana):** Both sides track the same underlying equity from two issuers (**xStocks** and **Backpack Securities**). The price ratio hovers near 1.00, keeping stock exposure intact while LPs collect trading fees from arbitrage between the two wrappers.

## Live Solana `ANTx/ANT` Pool Data (25 Dec 2026 UTC)

Data pulled from Raydium CLMM API v3 and SoFinance's public MCP (`https://sofinancelab.xyz/api/mcp`, no token required):

| Metric | ANTx/ANT (Raydium CLMM, 1 bps) |
| --- | --- |
| Pool Address | `4ucRRukotNEH4egVhR3xyQ7biLs5YWzNuCJwbas2TCpr` |
| TVL | $30,327 |
| 24h Volume / Fees | $135,300 (4.5× TVL) / $17.20 |
| 7d Volume / Fees | $729,351 / $88.52 |
| Raydium Pool APR (24h / 7d) | 20.7% / 8.76% |
| Best-range Est. Fee APR (7d, 18–25 Dec UTC) | **23.61%** (Micro: `1.0000–1.0004`, 47.8% in-range) |

### All 7-Day Range Presets (via `pool_get_range_apr`)

- **Micro (`1.0000–1.0004`):** 23.61% est. fee APR (47.8% in-range volume)
- **Tight (`0.9997–1.0007`):** 16.99% est. fee APR (84.8% in-range volume)
- **Standard (`0.9972–1.0032`):** 4.37% est. fee APR (99.5% in-range volume)
- **Wide (`0.9901–1.0102`):** 1.62% est. fee APR (100% in-range volume)

## Inspect Live Pools via Browser or Public MCP

- Browse live same-stock pools (no wallet needed to browse): [sofinancelab.xyz/pools](https://sofinancelab.xyz/pools)
- Connect your AI agent to the public SoFinance MCP (`pools_list`, `pool_get_range_apr` — no token required for reads): [sofinancelab.xyz/app/ai](https://sofinancelab.xyz/app/ai)

*Not a prediction. Not financial advice. Pool fee APR estimates reflect historical swap volume over the labeled window. Fees not guaranteed, and tokenized stocks carry issuer, freeze-authority, smart-contract, and out-of-range risks.*
