---
title: "Building SoFinance from zero: same-stock liquidity pools, on-chain data from GeckoTerminal, and an AI agent that never holds your keys"
description: "How the SoFinance team went from a Raydium-only tool for same-stock tokenized stock pools to a multi-DEX, multi-chain app, and then to an MCP server that lets AI agents prepare LP transactions for the user's own wallet. What we chose, what broke, and what we would do again."
datePublished: "2026-12-19"
dateModified: "2026-12-19"
slug: building-sofinance-same-stock-lp-and-ai-agent-on-solana
canonical: https://sofinancelab.xyz/blog/building-sofinance-same-stock-lp-and-ai-agent-on-solana
hero:
  src: /blog/building-sofinance-same-stock-lp-and-ai-agent-on-solana/card.png
  alt: "Building SoFinance from zero: same-stock LP across Solana DEXes, GeckoTerminal on-chain data, and non-custodial AI agent MCP"
cta:
  href: /pools/spcx-spcxx-raydium-1bps?amount=100&preset=tight
  label: "Preview the top same-stock pool"
  note: "Read live pools with no token required; sign locally from your wallet."
---
### Why we built it

Tokenized stocks now trade on Solana from several issuers. NVIDIA alone trades as NVDA and NVDAx; Tesla as TSLA and TSLAx; SpaceX as SPCX and SPCXx. Holders who want their tokens to work for them usually face two options: leave them idle, or put them in a pool with an unrelated asset such as USDC, where every move in the stock creates impermanent loss.

There is a third option. A **same-stock pool** pairs two tokens of the same stock from different issuers, such as NVDAx/NVDA. Traders swap between the two versions, and liquidity providers collect a share of the swap fees. The pool price is one token priced in the other, so it usually stays close to the fair ratio even when the stock itself moves a lot. That lets LPs use tight ranges. It does not remove stock price risk: both tokens still track the stock.

The catch is that each DEX exposes this differently. Raydium CLMM and Orca Whirlpool use ticks, Meteora DLMM uses bins, and positions, fee collection and rent behave differently on each. SoFinance is our answer: one self-custodial place where anyone can find same-stock pools across Solana DEXes, open a position from their own wallet, and manage it afterwards. We never hold users' keys.

### Starting point: Raydium CLMM, Next.js, and one shared engine

The first tagged public release (v0.1.0, 20 October 2026) was a non-custodial Next.js web app plus an MCP server for Raydium CLMM positions on same-asset RWA pairs. A shared engine powered both the web API and the MCP server, so humans and agents went through the same logic and the same safety gates: a price-impact cap, Solana's 1,232-byte transaction limit, full simulation, and re-verification before broadcast.

Even at that stage the app did the unglamorous parts: finding same-asset pairs, opening a position with range presets, adding liquidity by zapping one asset through Jupiter, compounding fees back in, and withdrawing to USDC, another token, or the original tokens.

Two details from that period still shape the code:

- **Transaction size.** Our test fixtures replay a real Jupiter swap plus a Raydium Token-2022 open captured on 10 October 2026. The original transaction was 1,524 bytes, over the limit, so the open path has a smaller sequential fallback.
- **Tokenized stock multipliers.** One token is not always one share. xStocks adjust a multiplier for dividends and splits, and the raw on-chain balance stays the same. The engine reads the on-chain ScaledUiAmount multiplier, and the app uses the ratio of the two tokens' multipliers as the fair price for a same-stock pool, but only when the pool price is within 2% of it.

### Growing past one DEX

The first release was Raydium only. Today /pools lists same-stock and same-asset pools on Raydium CLMM, Meteora DLMM, Orca and Byreal on Solana, plus Uniswap v4 on Robinhood Chain and Aerodrome, Uniswap v3 and Uniswap v4 on Base.

Adding venues taught us that "the same feature" is rarely the same code. Each DEX has its own range units, position accounts, rent and fee rules. So every DEX now implements one contract behind a registry, and a new venue is meant to get the same card, pool page, Plan, portfolio, open, add, withdraw, close, claim and compound flows as the others. A venue-parity test pins that shared surface, and any gap has to be listed there with its reason. Layers above the adapters are not allowed to branch on a DEX name.

Swaps got the same treatment later. Quoting and building a swap go through one provider-neutral interface, with Jupiter as the fallback provider.

### Not reinventing on-chain analytics: GeckoTerminal and the CoinGecko API

Range and fee estimates need price history and volume, not just the current pool state. We did not build our own indexer for that. The app uses GeckoTerminal's public API, which serves on-chain data through the CoinGecko API: daily candles for the last 7 complete UTC days of volume, and hourly candles to place that volume across price bins.

The estimate itself is range-aware. For each price bin inside a candidate range, it estimates fees from the volume that traded in that bin, the fee rate, the LP share of fees, and our share of the liquidity there. Two corrections mattered:

- **Rebasing.** Pool prices drift, so each day's price path is shifted to start at the current price. Without this, narrow ranges on drifting pools showed close to 0% of volume in range.
- **Empty bins.** Inside a candle, volume is split across the bins it crossed in proportion to the liquidity there. Bins with no liquidity get none, so a new LP is not credited with all the fees in a gap.

The rate limit was the hardest part. The keyless GeckoTerminal API limits calls per source IP, and our serverless functions share egress IPs. On 31 October, 14 of 18 Solana pools lost their price history in one refresh. What we changed:

- **Shared cache.** Hourly candles are cached for 30 minutes and daily candles for 60 minutes, shared across instances, with stale responses served while they refresh.
- **Don't retry a 429.** Retrying a rate limit only makes it worse. The first 429 starts a cooldown that respects `Retry-After` when sent. Server errors and timeouts still get one retry.
- **One call at a time.** Calls run serially, and the background refresh spaces them at least 12 seconds apart. On a 429 the run stops, and unfinished pools go first next time.
- **No data, no number.** If hourly candles are missing, the fallback would put all volume at the current price and badly overstate narrow ranges. In one live case a pool showed about 50% for its narrowest range, against about 9% with candles. So when history is missing we show no estimate instead of a guess.

### Extending it to AI agents

SoFinance already had an MCP server that could read data and prepare transactions. For the Long Tail hackathon, from 1 December 2026, we built the full agent path as a separate stdio MCP server, [sofinance-coingecko-mcp](https://github.com/sofinancelab/sofinance-coingecko-mcp). Claude Code, Codex, Hermes and Cursor can all talk to it.

The agent reads the same kind of on-chain data: Solana pool snapshots, the pools a token trades in, and OHLCV candles, from the public GeckoTerminal API with no key by default. It can list same-stock pools, compare venues, check the US market session, and score LP ranges.

This server handles rate limits differently from the web app, because it runs locally for one user. It caches pool searches for 60 seconds and candles for 180 seconds, and retries a 429 or 5xx up to four times with backoff, honouring `Retry-After`, capped at 8 seconds.

A few lessons were specific to agents:

- **Match same-stock pairs strictly.** The server matches a root ticker with the same ticker plus the xStock suffix, and keeps non-stock assets from being treated as a root. Otherwise venue comparisons mix in unrelated pools.
- **Model the market clock.** Tokenized stocks trade on-chain all the time, but the underlying market does not. The session clock runs on America/New_York time and separates the weekday overnight close from the weekend close: Thursday night is overnight closed, Saturday is weekend closed.
- **Score ranges with the current session in mind.** `optimize_lp_range` compares Tight, Balanced and Wide ranges using the share of traded volume that happened inside each range, weighted 55% across the full sample and 45% within the current session, multiplied by how concentrated the capital is.
- **Keep tool output short.** Agents repeat whatever a tool returns. In concise mode, tools return a few plain lines for the person, and unsigned transactions are stored locally behind a short `preparedRef` instead of being printed as base64.
- **Drop what we didn't need.** We started with a custom chat desk and removed it on 4 December, keeping the stdio server so any MCP client could use it.

### Keeping keys in the user's wallet

The server never holds a private key. It prepares unsigned Raydium CLMM transactions for USDC in and USDC out, and the person signs in their own wallet, Phantom in our demo.

For the demo we added an optional local Phantom bridge, with sending off by default. Before submission we closed gaps in it: the position NFT key stays in memory and is wiped after signing, spending caps are clamped at $13 and 8 transactions, a persisted ledger blocks sends if it cannot be read or written, mint and pool allowlists are required, and every send needs its own Phantom confirmation.

We also label data honestly. Estimated fee APR is shown as "Est. fee APR X% (based on past data; Fees not guaranteed)", and pool and range replies carry "Source: GeckoTerminal · Powered by CoinGecko API".

The recorded demo is a real Claude Code session on the SPCX/SPCXx Raydium CLMM pool: USDC in, a small add, a 50% reduce, and a close back to USDC.

### What we would tell other builders

1. **Use existing on-chain data APIs for history.** GeckoTerminal gave us pool discovery, snapshots and candles across venues without running an indexer.
2. **Treat rate limits as a design input.** Cache across instances, don't retry 429s in a shared serverless environment, serialize calls, and respect `Retry-After`.
3. **Show nothing rather than a misleading estimate.** A fallback that changes the answer fivefold is worse than a blank.
4. **Put every DEX behind one interface early.** Venue differences belong in adapters, not spread through the UI.
5. **Handle tokenized stock details explicitly:** issuer multipliers, fair-price checks, and the US market clock.
6. **Design agent output for people.** Short plain results, and transaction bytes kept out of the conversation.
7. **Keep signing with the user.** Prepare unsigned transactions, simulate before sending, and add caps and allowlists to anything that can send.

### Try it

- SoFinance: https://sofinancelab.xyz
- Pools: https://sofinancelab.xyz/pools
- CoinGecko RWA MCP server: https://github.com/sofinancelab/sofinance-coingecko-mcp
- 1:40 demo video: https://x.com/SoFinancelab/status/2129122200431317179
