---
title: "SpaceX Completes First Starship Double Catch — Inside the $SPCX/$SPCXx Solana Pool"
description: "SpaceX caught both Super Heavy and Ship 43 during Starship Flight 16 on 22 Dec 2026. Here is how $SPCX moved and how Solana's $SPCX/$SPCXx Raydium CLMM pool handled $1.41M in 7-day volume."
datePublished: "2026-12-23"
dateModified: "2026-12-23"
slug: spacex-starship-double-catch-spcx-spcxx-pool
canonical: https://sofinancelab.xyz/blog/spacex-starship-double-catch-spcx-spcxx-pool
hero:
  src: /blog/spacex-starship-double-catch-spcx-spcxx-pool/card.png
  alt: "First Full Starship Double Catch. Ship 43 & Super Heavy recovered at Starbase (22 Dec 19:44 UTC); 24 Starlink V3 deployed. Flight 16 double catch, 22 Dec 2026. $SPCX pre-market reaction (Nasdaq): $150.35 to $152.50, +1.43%; close 22 Dec 21:00 UTC $150.35, pre-mkt 23 Dec 11:51 UTC. Market moves described here are historical data, not a prediction. Same-stock pool, Raydium CLMM 1bp: $SPCX / $SPCXx, Backpack / xStocks, 0.37% 7d price band. Best-range est. fee APR (7D) 6.34% vs 1.41% pool, range 1.0001-1.0005. 7D volume $1.41M, TVL $300K, 7D fees $140.85. Picked from 7 days of fee data. Fees not guaranteed. 7-day on-chain volume (USD, BTC days): 24/7 trading through launch & catch: $217K (16), $349K (17), $209K (18), $128K (19), $89K (20, Sunday), $299K (21, launch), $196K (22, catch). Source: GeckoTerminal via Raydium pool, Dec 16-22 UTC. Hold the stock. Collect the fees. sofinancelab.xyz. 1bp pool, Fees not guaranteed. File photo (Flight 5 catch): Steve Jurvetson CC BY 2.0 Wikimedia Commons."
cta:
  href: /pools/spcx-spcxx-raydium-1bps?amount=100&preset=tight
  label: "Preview SPCX / SPCXx pool (Raydium 1 bps)"
  note: "Single-token deposit, no performance fee, free exit."
---
On **22 December 2026 at 19:44 UTC**, SpaceX completed the first full double catch of an orbital rocket in history during **Starship Flight 16**. Roughly 22.5 hours after catching the Super Heavy booster, the launch tower arms at Starbase, Texas caught Ship 43 following a 14-orbit mission that deployed 24 Starlink V3 satellites (liftoff was **21 December 2026 at 21:14 UTC**).

In a post on X that reached over **6.36 million views**, [@SpaceX](https://x.com/SpaceX/status/2135462114399494413) announced: *"Mechazilla catches Starship!"* CEO Elon Musk confirmed both stages returned in good shape and are planned to be reflown.

## How $SPCX Moved

Following Tuesday's regular-session close of **$150.35** (-0.94% at 21:00 UTC), SpaceX shares traded higher ahead of the Wednesday open:

- **22 Dec close (21:00 UTC):** $150.35 (StockAnalysis)
- **23 Dec pre-market (11:51 UTC):** **$152.50** (+$2.15, **+1.43%**; MarketWatch reported $152.60 / +1.49% at 11:50 UTC on 1.9M pre-market volume)

*Note: Market moves described here are historical data, not a prediction.*

## How Solana's $SPCX / $SPCXx Same-Stock Pool Traded

While U.S. equity markets only react during regular and extended sessions, Solana's tokenized equity pools stayed open continuously through both launch day and catch day.

On **Raydium CLMM (1 bp fee tier)**, the **$SPCX** (SpaceX – Backpack Securities) / **$SPCXx** (SpaceX xStock) pool (`DUzBLHZ5RZdftPuWVijsvjupndogRM1adGJpsR7YTJro`) recorded the following live metrics as of **23 December 2026 ~11:56 UTC**:

| Metric | Value | Source / Window |
| --- | --- | --- |
| TVL | **$300,450** | Raydium api-v3 |
| 24h Volume | $126,790 | Raydium api-v3 ($12.69 fees, 1.54% whole-pool fee APR) |
| 7d Volume | **$1,407,058** | Raydium api-v3 ($140.85 fees, 1.41% whole-pool fee APR) |
| 30d Volume | $13,877,906 | Raydium api-v3 ($1,389.32 fees, 5.55% whole-pool fee APR) |
| 7d Price Band | 0.9986 – 1.0023 | 0.37% wide |

Daily trading volume across the past seven UTC days (GeckoTerminal daily data via `/api/pool-daily-apr`):

- **16 Dec:** $217.4K
- **17 Dec:** $349.2K
- **18 Dec:** $208.9K
- **19 Dec:** $128.5K
- **20 Dec:** $88.8K (Sunday)
- **21 Dec (Flight 16 liftoff):** **$299.4K**
- **22 Dec (double catch):** **$195.6K**

## Same-Stock Ranges Picked From 7 Days of Fee Data

Unlike a traditional `Stock/USDC` pool — which sells half your equity exposure as the stock climbs — a same-stock `$SPCX / $SPCXx` pool pairs two tokenized representations of the same underlying stock. That kept the 7-day price band just **0.37%** wide (0.9986–1.0023).

Using SoFinance's `/api/pool-range-apr` model (7-day sample, **15–22 Dec 2026 UTC**, $213.3K average daily volume, snapshot refreshed 22 Dec 16:19 UTC):

- **Best-range (`micro`) est. fee APR (7d):** **6.34%** (range `1.0001–1.0005`, 65.7% of volume in range)
- **`tight` preset est. fee APR (7d):** **4.35%** (range `0.9997–1.0007`, 98.0% of volume in range)
- **`standard` preset:** 0.77% (`0.9972–1.0032`, 100% in range)
- **`wide` preset:** 0.23% (`0.9902–1.0103`, 100% in range)

*Fees not guaranteed. Trading fees depend on future volume, range occupancy, and pool liquidity. Both tokens carry Token-2022 issuer freeze authority and smart-contract/peg risks. Read the full [risk docs](/docs/risks) before providing liquidity.*

## Key Takeaway

Launch catalysts create multi-day windows where attention peaks outside standard market hours. On-chain same-stock pools let existing holders collect trading fees during those spikes while keeping exposure tied to the underlying stock rather than swapping out into stablecoins.

Explore live Solana tokenized-stock pools and compare ranges at [sofinancelab.xyz/pools](https://sofinancelab.xyz/pools).

*Sources: [@SpaceX](https://x.com/SpaceX/status/2135462114399494413), [Aviation Week](https://aviationweek.com/space/operations-safety/spacex-nails-first-double-catch-starship-super-heavy), [Benzinga](https://www.benzinga.com/markets/tech/26/12/64397727/whats-going-on-with-spacex-stock-wednesday-2), StockAnalysis, MarketWatch, Raydium api-v3, SoFinance `/api/pool-range-apr` & `/api/pool-daily-apr`. Card photo: Steve Jurvetson, CC BY 2.0 via Wikimedia Commons (Flight 5 tower catch).*
