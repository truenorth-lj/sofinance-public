---
title: "Titan Equities Goes Live on Solana: Onchain Pools vs Sunrise RFQ for Tokenized Stocks"
description: "Titan Equities routes Backpack stock tokens on Solana across onchain pools and Sunrise RFQ. Same-stock pool depth matters for LPs who collect the fees."
datePublished: "2026-12-03"
dateModified: "2026-12-03"
hero:
  src: /blog/titan-equities-onchain-pools-vs-sunrise-rfq/hero.png
  alt: "Titan Equities launch card, 3 Dec 2026 around 02:00 UTC. Onchain pools are compared with Sunrise RFQ, with 24-hour same-stock swap volume at 08:18 UTC: SPCX/SPCXx $1,421,754, ANT/ANTx $784,060, NVDA/NVDAx $218,716."
---

On 3 Dec 2026, around 02:00 UTC, Titan Exchange (@Titan_Exchange) launched **Titan Equities**, enabling trading of Backpack Securities tokenized stocks and ETFs on Solana via the Sunrise API. The names at launch are $ANT, $NVDA, $SPY, $QQQ, $SPCX, and $MU.

## Onchain pools versus Sunrise RFQ

Titan is a meta-aggregator. For these equities it compares onchain liquidity pool routes with Sunrise RFQ quotes and fills at the best available price. Titan stated it in the launch post:

> When onchain pools beat the RFQ, you get the pools.

Limit, DCA, Slice, and Conditional orders were extended to these equities as well.

## The volume Titan cited

Titan's launch article cites a wider volume picture. Solana stock-token volume reached a record $1.75B in a single week in November 2026, and $ANT surpassed $500M in spot volume during its first 10 days.

That is the whole stock-token market. The slice we watch is smaller: a same-stock pool pairs two issuers' tokens of one stock, such as an xStocks token and a Backpack token.

## Same-stock pools at 08:18 UTC

We read a snapshot of [sofinancelab.xyz/api/rwa-pairs](https://sofinancelab.xyz/api/rwa-pairs) at 2026-12-03T08:18:56Z. Each row is 24-hour swap volume, summed across venues for that stock.

| Pair | 24h swap volume | Venues in the sum |
|---|---:|---|
| **SPCX / SPCXx** | **$1,421,754** | Raydium $1,252,788 + Meteora $127,768 + Raydium $41,198 |
| **ANT / ANTx** | **$784,060** | Raydium $586,535 + Meteora $197,525 |
| **NVDA / NVDAx** | **$218,716** | Meteora $215,628 + Orca $3,052 + Raydium $37 |

On this snapshot, SPCX / SPCXx is the largest of the three. ANT / ANTx is next, with size on both Raydium and Meteora. NVDA / NVDAx is the smallest, and Meteora holds nearly all of it.

## Why depth matters for same-stock LPs

As more meta-aggregators route tokenized-stock order flow, they can send a swap to an onchain pool whenever the pool price beats the RFQ quote. A deeper same-stock pool is the one that can win that comparison and take the fill. In-range LPs collect the trading fees on those fills.

You can inspect live same-stock pools on [SoFinance](/pools). It is self-custodial: sign from your own wallet.

Fees not guaranteed. Out-of-range positions collect no fees; the two issuer tokens can drift apart; smart-contract and issuer-token risk apply.

## Sources

Checked 3 December 2026. Times in this piece are UTC.

1. [Titan Exchange launch post](https://x.com/Titan_Exchange/status/2128308560073494891) — Titan Equities on Solana via the Sunrise API, pool routes against Sunrise RFQ, the line quoted above, Limit / DCA / Slice / Conditional orders, and the $1.75B week and $ANT $500M figures cited in the launch article.
2. [Solana announcement](https://x.com/solana/status/2128320267915063336).
3. [Sunrise announcement](https://x.com/sunrise/status/2128313525797785692).
4. [TokenPost coverage](https://www.tokenpost.com/news/business/67454).
5. [defiprime coverage](https://defiprime.com/titan-equities-backpack-sunrise-rfq).
6. Same-stock 24-hour swap volume from [sofinancelab.xyz/api/rwa-pairs](https://sofinancelab.xyz/api/rwa-pairs) at 2026-12-03T08:18:56Z. Pair totals are the venue sums from that snapshot. SPCX / SPCXx: Raydium $1,252,788, Meteora $127,768, Raydium $41,198. ANT / ANTx: Raydium $586,535, Meteora $197,525. NVDA / NVDAx: Meteora $215,628, Orca $3,052, Raydium $37.
