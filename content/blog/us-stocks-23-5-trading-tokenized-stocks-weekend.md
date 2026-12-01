---
title: "Stocks Go 23/5 on Dec 6. For Tokenized Stocks, the Weekend Is What's Left"
description: "Nasdaq and NYSE Arca start 23/5 US stock trading on 6 Dec 2026. What changes, what stays closed, and why the weekend still matters for tokenized stocks."
datePublished: "2026-11-30"
dateModified: "2026-11-30"
hero:
  src: /blog/us-stocks-23-5-trading-tokenized-stocks-weekend/hero.png
  alt: Week timeline comparing lit US stock hours before and after 23/5 — 80 hours a week until 6 Dec, 115 hours from 7 Dec, with a 49-hour weekend close.
---

On Sunday 6 Dec at 9pm ET (Monday 7 Dec, 02:00 UTC), Nasdaq and NYSE Arca start trading US stocks 23 hours a day, five days a week.

For tokenized stocks, that matters. Their simplest pitch has been "trade $NVDA while New York sleeps." From next week, any broker connected to an exchange can say the same thing on weekdays. The weekend is the part 23/5 doesn't touch.

This piece covers what changes, what stays closed, and what it means for onchain stocks. All times are UTC unless marked ET. In December, ET is UTC−5.

## 1. What actually changes

Hours. The first session opens Mon 7 Dec at 02:00 UTC. From then on, exchanges run from Mon 02:00 UTC to Sat 01:00 UTC, with a 1-hour pause from 01:00 to 02:00 UTC on Tuesday through Friday (8–9pm ET, Monday to Thursday). The new overnight session runs 02:00–09:00 UTC. Nasdaq's version ends at 08:55 UTC and cancels all open orders when it ends.

Venues. Nasdaq expects five exchanges to quote in the overnight window: Nasdaq, NYSE Arca, Cboe EDGX, MEMX and 24X. The NYSE main market keeps its current hours.

Plumbing. The SEC approved Nasdaq's 23/5 rule in April and NYSE Arca's on 21 May. DTCC's NSCC moved clearing to 24x5 on 28 June. The SEC also approved the SIP plan changes, and the SIPs go live on the new schedule on 6 Dec. That means overnight trades print to the consolidated tape in real time, with a national best bid and offer (NBBO).

Guardrails. Overnight trading has a flat ±20% price band, set from the 4pm ET close and the last round-lot trade before 7:30pm ET. Orders outside the band are rejected. Splits, large dividends, and ticker or CUSIP changes trigger an overnight halt.

What doesn't move: the official open and close. Closing prices, index benchmarks and VWAP all stay tied to 9:30am–4pm ET (14:30–21:00 UTC).

One caveat: overnight US stock trading isn't new. Blue Ocean's ATS already runs 8pm–4am ET, and Robinhood's 24 Hour Market has routed orders there since 2023. Nasdaq says trading between 8pm and 4am ET recently passed 1% of average daily volume. It also says "most stocks never trade on a typical night." By value, the busiest overnight names are $MU (11%) and $SNDK (8%), plus $QQQ and chip ETFs, and the top 15 names make up over 60% of the flow. Most of these traders are in Asia.

So 6 Dec doesn't create overnight trading. It moves it onto the lit, public tape.

## 2. What doesn't change: the 49-hour weekend

Exchanges close at 8pm ET Friday (Sat 01:00 UTC) and reopen at 9pm ET Sunday (Mon 02:00 UTC). For those 49 hours there is no lit US stock market.

Holidays stay closed too. Nasdaq says 23/5 "will continue to observe U.S. market holidays." The next two both fall on a Friday: Christmas (25 Dec) and New Year's Day (1 Jan 2027). NYSE Arca's late session closes at 5pm ET on Thursday 24 Dec. By our count, that leaves about 76 hours with no lit market over Christmas (Thu 22:00 UTC to Mon 02:00 UTC) and about 73 hours over New Year (Fri 01:00 UTC to Mon 4 Jan 02:00 UTC).

Now count the whole week. A week has 168 hours. Until now, lit exchanges were open 80 of them (4am–8pm ET, Monday to Friday). From 7 Dec they're open 115. The hours with no lit US market drop from 88 a week to 53, and 49 of those 53 are a single block: the weekend.

## 3. What it means for tokenized stocks

### a) "24/7" now really means weekends and holidays

xStocks from @xStocksFi, Robinhood Stock Tokens, Ondo Stocks and Coinbase's tokenized stocks on Base all offer some version of "trade any time." On weekdays, a regulated exchange with a public quote will now offer the same.

Look at where the volume was. On Robinhood Chain, 67.1% of Q3 stock-token volume in the 60 largest pools happened while the NYSE was closed for its regular session. Only 18.2% happened on weekends (TokenPost, 11 Nov). The other ~49 points came on weekdays outside the regular session. From 7 Dec, every one of those weekday hours is lit-exchange time except the 1-hour nightly pause. The weekend share is the part that stays unique.

### b) Better weekday prices, harder weekend prices

Today, outside regular hours, market makers price tokens using ATS trades, index futures and their own models. Kraken's xStocks FAQ says this plainly, and adds that the price gap at Monday's open has historically been under 1%. From 7 Dec, weekday nights get a consolidated NBBO, which should give token pricing and oracles a cleaner weekday input.

Weekends work differently. Chainlink's 24/5 feeds already price more than $1.6B of tokenized stocks for Ondo, xStocks, Robinhood and Coinbase. Its new 24/7 product fills weekends with quotes from perpetual futures venues, and Chainlink is explicit that this "is not a live quote from the closed traditional exchange." Aave is the launch partner, using it to value collateral. On a weekend, a token's price is a derivative of a derivative.

### c) Mint and redeem hours decide who can arbitrage

A token tracks its stock because someone can mint new tokens or redeem them against real shares. When that door is shut, supply is fixed, and the price floats on whatever secondary liquidity is there.

- xStocks: secondary trading 24/7. Issuance and redemption run 24/5, aligned with US market hours.
- Robinhood Stock Tokens: the mint/burn window runs Monday 02:00 to Saturday 02:00 CET (Mon 01:00 to Sat 01:00 UTC in winter).
- Ondo Stocks: mint and redeem 24/7. Weekends run as a separate "Off-Hours" session for 35 listed assets, with their own size limits and possibly wider spreads.

![Issuer mint and redeem hours: xStocks 24/5 with no weekend minting, Robinhood Stock Tokens Monday 02:00 to Saturday 02:00 CET with no weekend minting, and Ondo Stocks 24/7 with a limited weekend Off-Hours session.](/blog/us-stocks-23-5-trading-tokenized-stocks-weekend/card_mint_hours.png)

Robinhood's window closes at Sat 01:00 UTC, the same moment the exchanges now close. For tokens without weekend minting, the weekend is the one stretch where they trade on a fixed supply, and after 6 Dec it's also the only stretch with no lit market to check against.

### d) The Monday reopen: price discovery and LP risk

There's evidence the weekend market carries information. TokenPost looked at 37 weekend and holiday episodes with a Monday gap of at least 1%. In all 37, Robinhood Chain stock tokens moved in the direction of the gap in the 30 minutes before the NYSE opened, and the median move was 86% of the gap. The median price difference between the 10 most active tokens and their shares fell from 29 bps in July to 13 bps at the end of September.

The other side of that: anyone providing liquidity in a token-versus-stablecoin pool over the weekend is quoting into the gap. When the lit market reopens, arbitrage closes the gap quickly, and LPs holding the stale side absorb it.

23/5 moves that moment earlier. The first lit, consolidated quote of the week moves from Mon 09:00 UTC (4am ET pre-market) to Mon 02:00 UTC. If you hold weekend positions, that new reopen time is worth noting.

### e) The weekend is next

Bruce Markets, an ATS backed by PEAK6 and Robinhood, plans a continuous weekend session for US stocks, pending regulatory review. Robinhood says it will offer 24/7 trading in certain US stocks in its app starting in 2027 (Bruce Markets, 29 Sep; CNBC, 30 Sep).

If that ships, the hours advantage of tokens shrinks again. What stays is what a broker can't easily copy: self-custody, wallet-to-wallet transfers, use as collateral, and composability with other onchain markets for eligible holders outside the US.

## 4. A Sunday snapshot from onchain

We track same-stock pools on Solana: two tokens of the same stock paired together, such as $NVDA from @Backpack against $NVDAx from @xStocksFi, on Raydium CLMM and Meteora DLMM. Here is the 24-hour swap volume up to 16:16 UTC on Sunday 29 Nov, a window entirely inside the weekend close:

- $NVDA / $NVDAx: $171K
- $ANT / $ANTx: $94K
- $SPCX / $SPCXx: $107K

For comparison, our weekday snapshots (24 hours to 08:16 UTC) showed $NVDA / $NVDAx at $1.98M on Tue 24 Nov and $573K on Wed 25 Nov, and $SPCX / $SPCXx at $350K and $556K. That puts this weekend at roughly 9–30% of those weekday readings. We left $ANT out of the comparison because its listing-week volume skews it. The weekend market is thinner, not dead.

## 5. What to watch

- Mon 7 Dec, 02:00 UTC: the first overnight session on the lit tape.
- Sat 12 to Mon 14 Dec: the first 49-hour weekend under 23/5. Does weekday token volume fall while the weekend share rises?
- Christmas and New Year: two back-to-back closures of about three days each.
- Ondo's Off-Hours limits, and whether other issuers extend their mint and redeem windows.
- Whether the Bruce Markets weekend session gets approved.

We'll run the same snapshot after the first 23/5 weekend and compare.

After 6 Dec, would you still trade tokenized stocks on a weekday?

Not financial advice. Pool volume is past activity, and LPs who collect trading fees also carry price risk. Fees not guaranteed.

## Sources

Checked 29 November 2026.

1. [NYSE Arca Regulatory Memo RM-26-08 (10 Nov 2026)](https://www.nyse.com/publicdocs/nyse/markets/nyse-arca/rule-interpretations/2026/Extended_Hours_Trading_(Arca_Equities)_(11.10.2026).pdf) — sessions, Sunday 9pm–Friday 8pm ET, pause Monday–Thursday, no overnight auction, holiday rule.
2. [Nasdaq Equity Trader Alert ETA2026-72 (20 Nov 2026)](https://www.nasdaqtrader.com/TraderNews.aspx?id=ETA2026-72) — 9pm–3:55am ET, orders cancelled at 3:55.
3. [Nasdaq, "What is 23/5 trading?" (23 Oct 2026)](https://www.nasdaq.com/newsroom/nasdaq-explains-what-is-23-5-trading) — holidays observed, crosses preserved.
4. [Nasdaq Economic Research, "All About How 23/5 Trading Will Work" (20 Nov 2026)](https://www.nasdaq.com/economic-institute/the-print/all-about-how-235-trading-will-work) — five exchanges, overnight volume, price band, and flow concentration.
5. [NYSE Extended-Hours FAQ (Nov 2026)](https://www.nyse.com/publicdocs/nyse/NYSE_Extended_Hours_Trading_FAQ.pdf) — NYSE main keeps its current hours.
6. [Simpson Thacher (24 Nov 2026)](https://www.stblaw.com/further-developments-in-extended-trading-23-5-trading-to-begin-in-december-2026/) — SEC approved NYSE Arca on 21 May 2026; Cboe EDGX, MEMX, and 24X rules; corporate-action halts.
7. [Federal Register, SEC accelerated approval of Nasdaq 23/5 (SR-NASDAQ-2025-109, published 15 April 2026)](https://www.federalregister.gov/documents/2026/04/15/2026-07259/).
8. [SIP Operating Committees press release (7 Jul 2026)](https://www.prnewswire.com/news-releases/sips-receive-sec-approval-for-extended-trading-hours-initiative-302820006.html) — SEC approved CTA/UTP amendments; live 6 Dec.
9. [DTCC NSCC 24x5 (go-live 28 June 2026)](https://www.dtcc.com/press-releases/2026/nscc-now-live-with-clearing-hours-extended) and the [24x5 initiative page](https://www.dtcc.com/initiatives/24x5).
10. [SEC order 34-106061 re 24X (7 Aug 2026)](https://www.sec.gov/files/rules/exorders/2026/34-106061.pdf) — context only; 24X was not yet running overnight at the time of writing.
11. [NYSE holiday calendar](https://www.nyse.com/trade/hours-calendars/) — Christmas Friday 25 Dec 2026, early close Thursday 24 Dec, Arca late session to 5pm; New Year Friday 1 Jan 2027.
12. [Robinhood 24 Hour Market support](https://robinhood.com/us/en/support/articles/24hour-market/), [Blue Ocean FAQ](https://www.blueocean-tech.io/faq/) (8pm–4am ET Sunday–Thursday), and [Blue Ocean's 2023 Robinhood note](https://blueocean-tech.io/2023/12/07/robinhood-adds-141-stocks-and-etfs-to-24-5-trading-service/).
13. [xStocks FAQ](https://docs.xstocks.fi/docs/frequently-asked-questions) and [Market Flow](https://docs.xstocks.fi/docs/issuance-and-redemption/market-flow) — secondary trading 24/7, issuance and redemption 24/5.
14. [Kraken xStocks FAQ (updated 11 Nov 2026)](https://support.kraken.com/articles/xstocks-faq) — off-hours market-maker pricing via ATS, futures, and models; Monday open mismatch historically under 1%.
15. [Robinhood Chain Stock Tokens docs](https://docs.robinhood.com/chain/stock-tokens/) — tokenization window Monday 02:00–Saturday 02:00 CET; Chainlink feeds; 24/7 onchain trading.
16. [Ondo Off-Hours Trading docs](https://docs.ondo.finance/ondo-stocks/off-hours-trading) — 35 listed assets, own limits, wider spreads. [Ondo PR (18 Nov 2026)](https://www.prnewswire.com/news-releases/ondo-stocks-to-launch-anton-with-247-mint-and-redeem-live-on-ipo-day-302943756.html) — 24/7 mint and redeem.
17. [CoinDesk (24 Aug 2026), Coinbase tokenized stocks on Base](https://www.coindesk.com/business/2026/08/24/coinbase-debuts-tokenized-stocks-on-base-network-joining-race-to-bring-equities-on-blockchain).
18. [Chainlink 24/7 (29 Oct 2026)](https://chain.link/blog/introducing-chainlink-24-7) — more than $1.6B of tokenized stocks for Ondo, xStocks, Robinhood, and Coinbase; weekend quotes from perpetual futures venues, "not a live quote from the closed traditional exchange"; Aave is the launch partner.
19. [TokenPost (11 Nov 2026)](https://www.tokenpost.com/news/investing/54562) — 67.1% of volume outside NYSE regular hours, 18.2% on weekends, 37/37 gaps, median 86% of the gap, 29→13 bps. The underlying study (loreresearch.xyz) is paywalled and was not read directly.
20. [Bruce Markets PR (29 Sep 2026)](https://www.brucemarkets.com/markets-to-be-open-seven-days-a-week-bruce-markets-to-launch-first-continuous-weekend-us-equities-trading-with-strategic-investments-led-by-peak6-and-robinhood/) and [CNBC (30 Sep 2026)](https://www.cnbc.com/2026/09/30/robinhood-unveils-weekend-hours-ai-agents-to-allow-users-to-trade-nonstop.html).
21. Own pool data from [sofinancelab.xyz/pools](https://sofinancelab.xyz/pools), snapshots taken at 16:16 UTC on 29 Nov 2026 ($NVDA $171,104, $ANT $93,916, $SPCX $106,623) and weekday comparisons at 08:16 UTC on 24 Nov and 25 Nov. Same-stock pools: Backpack-issued token versus the matching xStocks token, on Raydium CLMM and Meteora DLMM.

Holiday and weekly hour counts labelled "by our count" in the body are our arithmetic from the NYSE calendar and RM-26-08 session rules, not a figure quoted from those sources.

This piece was first published as an [X Article](https://x.com/SoFinancelab/status/2127097323784429999) on 30 November 2026.
