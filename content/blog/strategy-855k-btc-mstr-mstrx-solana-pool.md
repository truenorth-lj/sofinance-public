---
title: "Strategy Triples Weekly Bitcoin Buy to 1,500 BTC — How the $MSTR/$MSTRx Solana Pool Reacted"
description: "Strategy's 21 Dec 2026 Form 8-K confirmed 1,500 BTC bought (855,000 BTC total, no sale) and $328.3M of STRC buybacks. Here is how Solana's $MSTR/$MSTRx Raydium CLMM pool handled $943.1K in 7-day volume."
datePublished: "2026-12-22"
dateModified: "2026-12-22"
slug: strategy-855k-btc-mstr-mstrx-solana-pool
canonical: https://sofinancelab.xyz/blog/strategy-855k-btc-mstr-mstrx-solana-pool
hero:
  src: /blog/strategy-855k-btc-mstr-mstrx-solana-pool/card.png
  alt: "Strategy triples weekly $BTC buy. SEC Form 8-K, 21 Dec 13:00 UTC: 500 to 1,500 BTC, +200% WoW, $68.3M, avg $45,551 / BTC. Weekly BTC acquired (filings): 500 BTC Nov 30 to Dec 6, 500 BTC Dec 7 to Dec 13, 1,500 BTC Dec 14 to Dec 20; total 855,000 BTC. STRC buyback $328.3M, USD assets $4.7B, BTC sold 0 BTC (none). Michael Saylor, Executive Chairman, $MSTR. Same-stock pool, Solana: $MSTR / $MSTRx, Raydium CLMM, 0.05% tier, Backpack x xStocksFi. 7D volume $943.1K (10.1x pool TVL), 7D pool fees $471.60 ($28.64 in last 24h), pool TVL $93.4K ($5.87M 30d volume), 7D price band 0.49% (0.9977 to 1.0026), live MSTRx / MSTR ratio 1.0010. Data: 22 Dec 2026, 12:01 UTC. Hold the stock. Collect the fees. sofinancelab.xyz. Total pool fees before protocol split. Fees not guaranteed. Not a prediction."
---
On **21 December 2026 at 13:00 UTC**, Strategy Inc. (`$MSTR`) filed a Form 8-K with the SEC covering **14–20 December 2026** that settled last week's market chatter around wallet movements: **no bitcoin was sold**, and Strategy instead **tripled its weekly BTC purchase**.

## Key Numbers from the 21 Dec 2026 Form 8-K

- **Weekly BTC bought:** **1,500 BTC** for **$68.3 million** (average **$45,551/BTC**, inclusive of fees) — up **+200%** from the **500 BTC** weekly pace in each of the prior two weeks, and the largest weekly purchase since 21–27 September 2026 (1,665 BTC at $85,681).
- **Total treasury (as of 20 Dec 2026):** **855,000 BTC**, acquired for **$64.42 billion** at an average of **$75,340/BTC**.
- **ATM proceeds & capital split:** Strategy sold **10,933,462 MSTR shares** for **$629.5 million** in net proceeds (up from 5,548,373 shares / $364.9 million the prior week). It deployed **$328.3 million** to repurchase **3,530,104 STRC preferred shares** (~$93.00/share avg), **$68.3 million** to BTC (~11% of proceeds, up from ~6.5% the week before), and allocated **$232.9 million** to USD cash. Executive Chairman Michael Saylor reported **$4.7 billion** in total USD Assets on X.
- **Equity price context:** `$MSTR` closed at **$57.98** on 21 Dec 2026 (21:00 UTC), down **1.98%** from its 18 Dec close of **$59.15** (and up **8.1%** from its 16 Dec close of **$53.63**). Pre-market trading stood at **$58.16** (+0.31%) at 12:00 UTC on 22 Dec.

## How Solana's Same-Stock `$MSTR / $MSTRx` Pool Traded

Headline weeks typically trigger wrapper rebalancing and arbitrage across issuers — in this case, **Backpack Securities' `$MSTR`** and **xStocksFi's `$MSTRx`** in the **Raydium CLMM 0.05%** pool (`CxEUkLtuPsmiVgmnaCnEM7Ki6yzLiuP8wE7dVKUTWXdQ`).

Snapshot from **Raydium API v3** as of **22 December 2026, ~12:01 UTC**:

| Metric | Value | Notes |
| --- | --- | --- |
| Pool TVL | **$93,436** | Raydium CLMM, 0.05% fee tier |
| 24h Volume | **$57,275** | $28.64 total pool fees |
| 7d Volume | **$943,127** | **10.1x** weekly TVL turnover |
| 7d Pool Fees | **$471.60** | Total pool fees before protocol fee split |
| 30d Volume | **$5,869,090** | $2,934.96 total pool fees (62.8x TVL) |
| 7d Price Band (`MSTRx/MSTR`) | **0.9977 – 1.0026** | **0.49%** total band width |
| Live Ratio | **1.0010** | Cross-check DexScreener: 450 txns in 24h |

*Note: Onchain snapshot cross-checked with DexScreener ($93,683 liquidity, $73,998 24h volume) and SoFinance's `/api/rwa-pairs` endpoint (22 Dec 08:15 UTC: $92,352 TVL, $70,133 24h volume). Past volume and fees do not guarantee future results.*

### Historical Range Analysis (7-Day Window)

Using **7 days of fee data** (14–21 December 2026 UTC, average daily volume **$138,361**, LP fee share **0.84** via SoFinance's `/api/pool-range-apr`):

- **Tight (`1.00010 – 1.00110`):** **41.65%** est. fee APR (39.0% of volume fell in range)
- **Standard (`0.99760 – 1.00361`):** **25.78%** est. fee APR (100% of volume fell in range)
- **Wide (`0.99064 – 1.01066`):** **7.76%** est. fee APR (100% of volume fell in range)

These figures reflect historical pool activity over the 7-day sample window only — not LP total return, and they exclude impermanent loss, out-of-range downtime, and issuer/wrapper risk. **Fees not guaranteed.**

## Why Same-Stock LPs Care

A single-stock LP pairing `$MSTR` against `$USDC` exposes liquidity providers to directional impermanent loss whenever corporate filings move the underlying stock. Pairing two tokenized versions of the same stock (`$MSTR / $MSTRx`) keeps the pool ratio anchored close to 1:1 — here within a **0.49%** range across a week that included both wallet-movement rumors and a Form 8-K tripling Strategy's BTC buys — while LPs collect trading fees from the turnover.

Explore live Solana same-stock pools and ranges picked from 7 days of fee data at [sofinancelab.xyz/pools](https://sofinancelab.xyz/pools?utm_source=blog&utm_medium=internal&utm_campaign=20261222-mstr-855k).

*Risks include smart-contract risk, depeg/wrapper divergence, out-of-range positions, and issuer freeze controls. Not financial advice.*

## Sources
- [Strategy Form 8-K (21 Dec 2026 13:00 UTC) via StockTitan](https://www.stocktitan.net/sec-filings/MSTR/8-k-strategy-inc-reports-material-event-fedf6d19a145.html)
- [Bitcoin Magazine — Strategy Buys 1,500 Bitcoin at $45,551](https://bitcoinmagazine.com/news/strategy-mstr-buys-1500-bitcoin-at-45551)
- [FinanceFeeds — MSTR Stock $58: Filing Shows 1,500 BTC Bought, No Sale](https://financefeeds.com/mstr-stock-58-monday-8-k-1500-btc-bought-no-sale-855000-holdings-bull-71-bear-51/)
- [Michael Saylor's 21 Dec 2026 post on X](https://x.com/saylor/status/2134998301967872127)
- [Raydium API v3 (`$MSTR / $MSTRx` CLMM)](https://dexscreener.com/solana/cxeukltupsmivgmnacnem7ki6yzliup8we7dvkutwxdq)

*Card portrait: Michael Saylor by ReasonTV via Wikimedia Commons (CC BY 3.0).*
