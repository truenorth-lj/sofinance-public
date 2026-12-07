---
title: "+17.65% Annualized Share-Denominated Alpha With -0.12% Max Drawdown: 66 Days of Live Passive Market-Making"
description: "A 66-day live passive market-making test across six tokenized markets, measured in share terms against a 1-share buy-and-hold benchmark, through December 2, 2026 UTC."
datePublished: "2026-12-02"
dateModified: "2026-12-02"
hero:
  src: /blog/live-passive-market-making-share-denominated-alpha/share-nav-curves.png
  alt: "Share-denominated cumulative NAV, daily mark-to-market, as of 2026-12-02 UTC. The upper panel shows cumulative share-terms net asset value for HOOD, INTC, GOOGL, SPCX, NVDA, hSOL/SOL, and the capital-weighted composite, against a flat buy-and-hold one-share benchmark at 1.0000. The lower panel shows the composite daily mark-to-market path, including cross-issuer basis, tracking realized fee accrual."
---

If you hold a stock you already believe in, your share count stays fixed. You capture the stock's price move, and nothing else.

Over the past 66 days (through December 2, 2026 UTC), we ran a live passive market-making test across six tokenized markets to measure a simple question: **how much share-denominated alpha can a two-sided quoting strategy collect on top of a 1-share buy-and-hold benchmark, and how much tracking error does it take to get there?**

Every number below comes from live execution—no simulations, no synthetic fills.

### The Setup: Stripping Out Stock Direction

Most performance reports mix equity market direction with strategy skill. If $HOOD rallies 20%, any strategy holding it looks good.

We stripped out underlying equity price moves completely and measured performance in **share-equivalent units**, where **1.0000 NAV = holding 1 share** (0% excess return, 0% tracking volatility). In share terms, a strategy's Sharpe ratio equals its **Information Ratio (IR)** against buy-and-hold.

How does the strategy work? When two issuers list tokenized versions of the same underlying stock, small price discrepancies—a **cross-issuer basis**—appear throughout the day as order flow hits one venue or the other. By posting passive two-sided quotes around parity, the strategy collects bid-ask trading fees whenever arbitrageurs bring the two instruments back in line, while keeping directional exposure anchored to the same stock.

### Headline Results: 66.1 Days Live (Capital-Weighted Composite)

Across the capital-weighted composite over 66.1 days:

- **Annualized Share-Denominated Alpha:** **+17.65%**
- **Cumulative Daily Mark-to-Market Return (TWR):** **+3.94%** (simple annualized: **+21.74%**)
- **Daily Mark-to-Market Maximum Drawdown:** **-0.120%** (realized event-level drawdown: **-0.007%**)
- **Annualized Tracking Volatility:** **~1.69%**
- **Information Ratio (share-terms Sharpe):** **12.68** (n = 66 daily observations)
- **Calmar Ratio** (annualized TWR / |MTM MDD|): **181**

![Share-denominated cumulative NAV, daily mark-to-market, as of 2026-12-02 UTC. The upper panel shows cumulative share-terms net asset value for HOOD, INTC, GOOGL, SPCX, NVDA, hSOL/SOL, and the capital-weighted composite, against a flat buy-and-hold one-share benchmark at 1.0000. The lower panel shows the composite daily mark-to-market path, including cross-issuer basis, tracking realized fee accrual.](/blog/live-passive-market-making-share-denominated-alpha/share-nav-curves.png)

The bottom panel of the chart above is the most telling piece: daily mark-to-market NAV (which includes cross-issuer basis fluctuations) tracks realized fee accrual closely. Almost all of the cumulative +3.94% share-denominated gain came from realized fee capture rather than temporary basis noise.

### Market-by-Market Breakdown

Focusing first on the three equity markets with **30 to 66 days** of live history—where daily variance has had time to settle:

| Market | Live Days | Annualized Alpha | Cumulative MTM TWR | Daily MTM Max Drawdown | Information Ratio | Calmar Ratio |
|---|---:|---:|---:|---:|---:|---:|
| **Composite (capital-weighted)** | **66.1d** | **+17.65%** | **+3.94%** | **-0.120%** | **12.68** | **181** |
| **$HOOD** | 54.2d | +31.36% | +5.54% | -0.722% | 4.32 | 52 |
| **$SPCX** | 66.1d | +16.82% | +3.44% | -0.135% | 10.92 | 140 |
| **$INTC** | 31.7d | +14.72% | +1.85% | -0.025% | 11.85 | 849 |

- **$HOOD** led the 30+ day cohort at **+31.36% annualized share-denominated alpha** (+5.54% cumulative over 54.2 days). It also experienced the widest mark-to-market swings (**-0.722% MDD**, IR **4.32**), reflecting heavier two-way flow and occasional temporary cross-issuer basis widening.
- **$SPCX** ran the full **66.1 days** with **+16.82% annualized alpha** (+3.44% cumulative) and a shallow **-0.135% MDD** (IR **10.92**, Calmar **140**).
- **$INTC** delivered **+14.72% annualized alpha** over 31.7 days (+1.85% cumulative) with remarkably tight tracking (**-0.025% MDD**, IR **11.85**, Calmar **849**).

![Annualized share-terms alpha, information ratio, and underwater maximum drawdown, as of 2026-12-02 UTC. The left panel shows horizontal bars of annualized share-terms alpha and information ratio for HOOD, INTC, GOOGL, SPCX, hSOL/SOL, NVDA, and the capital-weighted composite. The right panel shows daily underwater curves and each market's maximum drawdown.](/blog/live-passive-market-making-share-denominated-alpha/alpha-mdd-dashboard.png)

[See this pool's fee estimate →](/pools/spcx-spcxx-raydium-1bps?utm_source=blog&utm_medium=cta&utm_content=live-passive-market-making-share-denominated-alpha)

#### Shorter-Sample Markets (Included for Transparency)

Three newer markets were added later in the test. Short windows amplify both annualized alpha and tracking noise, so we separate them from the 30+ day core:

- **$NVDA** (11.1 days): **+79.89%** annualized alpha | **+2.33%** cumulative MTM TWR | **-0.047%** MTM MDD | IR **13.36** (n = 11). Elevated trading activity compressed into a short window inflates annualized figures.
- **$GOOGL** (6.7 days): **+0.06%** annualized alpha | **-0.11%** cumulative MTM TWR | **-0.106%** MTM MDD | IR **-7.22** (n = 7). A useful reminder that over a single week, small cross-issuer basis moves can temporarily outweigh fee accrual.
- **hSOL/SOL** (3.0 days, non-equity benchmark pair): **+63.64%** annualized alpha | **+0.53%** cumulative MTM TWR | **-0.002%** MTM MDD (IR/Calmar not meaningful at n < 5). Note: this is a SOL-denominated pair rather than a same-stock equity pair, and its return includes staking-basis drift.

### Why Share-Terms Risk Looks Different From Directional Market-Making

Conventional market-making against cash (stock vs. USD) exposes the market maker to adverse selection whenever the stock trends sharply—leaving you holding fewer shares on the way up and more on the way down.

Quoting two representations of the **same underlying stock** changes that risk profile:
1. **Directional neutrality vs. the stock:** Because both legs track the same equity, broad market moves do not force directional inventory drift against cash.
2. **Tight tracking error:** In normal basis regimes, inventory shifts only when the two issuers diverge slightly, which arbitrage flow tends to mean-revert—keeping daily tracking volatility around **1.69% annualized** in our 66-day composite.
3. **Compounding in share terms:** Fees collected in either leg add directly to share-denominated NAV.

### What Could Break This (Honest Caveats)

High Information Ratios in short live windows deserve skepticism, not hype. Four real risks apply:

- **Short sample & calm basis regime:** 66 days is still a short live sample, and most of that window occurred in a relatively calm cross-issuer basis environment. A sustained basis dislocation between issuers would widen mark-to-market drawdowns well beyond -0.12%.
- **Quote inactivity / boundary risk:** Passive quotes only collect trading fees while the cross-issuer price trades inside the quoted spread band. If the basis moves outside that band, fee collection pauses until prices revert or quotes are manually repositioned.
- **Short-window annualization:** Annualizing 3-day or 11-day figures ($NVDA, hSOL/SOL) exaggerates both upside and variance. Look at the 30–66 day markets and cumulative figures first.
- **Issuer & venue risk:** Tokenized equities carry issuer, custody, and settlement-venue risk separate from the underlying listed stock.

### Try Checking Live Markets Yourself

We built SoFinance so self-custodial holders can inspect live same-stock spreads, historical fee estimates, and preset quoting bands—and sign every transaction from their own wallet—in about 30 seconds.

[See this pool's fee estimate →](/pools/spcx-spcxx-raydium-1bps?utm_source=blog&utm_medium=cta&utm_content=live-passive-market-making-share-denominated-alpha)

*Disclosure: Live internal market-making test through 2026-12-02 UTC. Fees not guaranteed. Past live performance is not a prediction of future results. Not investment advice.*
