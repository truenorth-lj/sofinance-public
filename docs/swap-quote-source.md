# Swap quote source (Jupiter / Bitget Wallet)

Server-only setting that adds Bitget Wallet's Swap API as a second quote source next to Jupiter.
Default is Jupiter only; with the default nothing changes and no Bitget request is made.

## Configure

| Variable | Values | Default | Notes |
|---|---|---|---|
| `SWAP_QUOTE_SOURCE` | `jupiter` \| `bitget` \| `best` | `jupiter` | Empty or unknown values mean `jupiter`. |
| `BGW_API_KEY` | Bitget Wallet portal API key | unset | Server-only. Without key **and** secret Bitget is skipped (falls back to Jupiter). |
| `BGW_API_SECRET` | Bitget Wallet portal API secret | unset | Server-only; HMAC-SHA256 signing, never sent or logged. |
| `BITGET_QUOTE_TIMEOUT_MS` | integer ms | `2500` | Capped at 10000. |

`BGW_PARTNER_CODE` is not needed for API calls (the portal says the partner code is optional and only used by the BD team).

- `jupiter`: today's behaviour, Jupiter only.
- `bitget`: Bitget's quote is the selected quote whenever it succeeds; any Bitget failure falls back to Jupiter.
- `best`: both are quoted in parallel and the larger output is selected (ties keep Jupiter).

## What it does today: quote-only, shadow comparison

Bitget is **quote-only** (`executable: false`). Every quote shown to users and every route that is built and
signed is still Jupiter's. With `bitget` or `best`, the homepage Buy quote (`quoteSpotSwap`, `/api/spot-swap-quote`)
asks Bitget in the background, after the Jupiter request has started, and logs one line per quote:

```json
{"swapQuoteSource":true,"context":"spot-swap-quote","source":"best","selected":"bitget","executed":"jupiter","inputAmount":"5000000000","jupiterOut":"…","bitgetOut":"…","bitgetVsJupiterBps":0.38,"bitgetMarket":"bgwaggregator"}
```

`selected` is the provider the setting would pick; `executed` is what SoFinance actually uses (always `jupiter`).
On failure the line carries `bitgetFailure`: `not_configured`, `rate_limited`, `timeout`, `aborted`, `http`,
`api_error`, `invalid_response` or `network`. No latency is added to the user's quote and no key, secret, signature
or wallet is logged.

Open, add-liquidity input swaps, compound, withdraw and the SOL swap step are not wired: they build Jupiter
instructions into SoFinance's own atomic transactions and stay Jupiter-only.

## Fees

SoFinance's fee is unchanged (10 bps on the swapped input, paid through Jupiter `platformFeeBps` into the fee wallet).
For a fair comparison the Bitget adapter quotes the input **minus the same `computeSwapFee` amount**, with Bitget's
partner fee `feeRate=0`. Bitget still keeps its own platform fee inside its output (about 3 bps on same-chain swaps in
the 2026-12-09 retest), so a user routed through Bitget would pay 10 bps (SoFinance) + ~3 bps (Bitget) before price.

## Why Bitget cannot execute yet

Bitget's Instruction Mode (`/bgw-pro/swapx/pro/swap`) returns an unsigned transaction (`calldata`) plus
`instructionLists` and lookup tables, so composing it into our transactions is technically possible, but it would
need decisions and changes that this PR does not make:

1. **Fee path.** Our fee is a Jupiter platform fee into a pre-created fee-wallet ATA, checked by
   `assertPlatformFeeQuote` and the swap-instruction fee-account check. Bitget charges partner fees via `feeRate` to a
   recipient configured in the Bitget portal. Executing via Bitget means changing how the fee is collected (LJ decision).
2. **Program allowlist.** `ALLOWED_SWAP_PROGRAM_IDS` admits the Jupiter v6 program and a few system programs; Bitget's
   router program(s) would have to be reviewed and added.
3. **Route shape.** Builders consume Jupiter's `BuildRoute` (setup / swap / cleanup instructions, `routePlan`,
   `otherAmountThreshold`, slippage checks, account budgets via `maxAccounts`). A Bitget adapter would have to map
   `instructionLists` onto that shape and pass the same guards and simulation.
4. **Order lifecycle.** `/pro/swap` creates an order id with a deadline (120 s on Solana by default); it is not a
   pure quote, so it must never run on preview paths.

## Cost and limits (paid-service cost guard)

- No public per-request price for the Bitget Wallet Swap API; keys are created self-serve in the portal.
- The test key is limited to **1 request per second**. The client claims one slot per 1.1 s per server process and
  **skips** (never queues or retries) anything inside the window, logging `rate_limited` and using Jupiter.
- Bitget is called only when `SWAP_QUOTE_SOURCE` is `bitget` or `best`, and only on the Buy quote; never in CI or
  unit tests (all mocked), health checks or retry loops.
- Estimate: one Bitget call per Buy quote request (issuer fallbacks within the same second are skipped).

## Manual comparison

`scripts/swap-quote-compare.ts` runs the same adapters read-only (no wallet, no transaction, no order):

```bash
set -a; . /path/to/.env.bitget; set +a
E2E_KEYLESS_JUPITER=1 node --import tsx scripts/swap-quote-compare.ts   # or with JUPITER_API_KEY set
```
