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

## What it does today: compared, not executed

Bitget quotes are compared but not executed. Every quote shown to users and every route that is built and signed is
still Jupiter's. With `bitget` or `best`, the homepage Buy quote (`quoteSpotSwap`, `/api/spot-swap-quote`) asks
Bitget in the background, after the Jupiter request has started, and logs one line per quote:

```json
{"swapQuoteSource":true,"context":"spot-swap-quote","source":"best","selected":"bitget","executed":"jupiter","inputAmount":"5000000000","jupiterOut":"…","bitgetOut":"…","bitgetVsJupiterBps":0.38,"bitgetMarket":"bgwaggregator","bitgetExecutionBlockers":["fee_collection_unsupported","router_not_allowlisted"]}
```

`selected` is the provider the setting would pick; `executed` is what SoFinance actually uses. A quote is executed only
when it is `executable`; a Bitget quote is executable only when `bitgetExecutionBlockers()` is empty, which it is not
today (see below), so `executed` stays `jupiter`. On failure the line carries `bitgetFailure`: `not_configured`,
`rate_limited`, `timeout`, `aborted`, `http`, `api_error`, `invalid_response` or `network`. No latency is added to the
user's quote and no key, secret, signature or wallet is logged. While a blocker stands, no Bitget order (`/pro/swap`)
is ever requested by the app.

## Fees

SoFinance's fee is unchanged (10 bps on the swapped input, paid through Jupiter `platformFeeBps` by the swap
instruction itself into the fee wallet's pre-created input-mint account). For a fair comparison the Bitget adapter
quotes the input **minus the same `computeSwapFee` amount**, with Bitget's partner fee `feeRate=0`, so both outputs are
net of the same SoFinance fee. Bitget still keeps its own fee inside its output: **3 bps of the input** on same-chain
Solana swaps (`swapFee.feeRate = 0.0003` in every order we requested; in a 100 USDC simulation 0.02997 USDC went to
Bitget's account `3G793TQ7…5zAr`, owner `8Xjuu3Me…KMsq`). A user routed through Bitget would pay 10 bps (SoFinance) +
3 bps (Bitget) before price.

## Execution: what is built, what blocks it

Built and tested (`packages/engine/src/swap/quote-source/bitget/`):

- `order.ts`: `fetchBitgetOrder` asks `/pro/swap` (v0, `rich`, `wei`, `feeRate: 0`, slippage = `SLIPPAGE_BPS`, our
  `toMinAmount`, wallet as sender and recipient) and `readBitgetOrder` validates the response. Creating an order sends
  nothing on chain; the order id expires by itself.
- `route.ts`: `bitgetOrderRoute` maps an order onto `BuildRoute`: Bitget's ComputeBudget instructions (CU limit, CU
  price, a 256 KiB heap frame the router needs, and a `jitodontfront…BitgetWaLLet` marker account) go to
  `computeBudgetInstructions`; the single router instruction is `swapInstruction`; there is no setup or cleanup (the
  router creates the output token account itself). It refuses more than one swap instruction, any signer other than
  the wallet, a minimum output below the confirmed minimum or above the quoted output, a swap that does not write the
  wallet's own input and output accounts, and an order with less than 45 s left of Bitget's 120 s deadline
  (`assertBitgetOrderFresh`: rebuild or use Jupiter instead of signing it).
- `execution.ts`: `bitgetRouteBlockers` applies the checks a Jupiter route passes: the swap instruction must pay exactly
  our fee into the fee account (`platformFee` + writable fee account), every program must be in
  `ALLOWED_SWAP_PROGRAM_IDS`, and the order must not be about to expire. `bitgetExecutionBlockers` is the same gate
  before any order is requested.

Two blockers stand, so the Buy build (`buildAndSimulateSpotSwap`) is unchanged and always Jupiter:

1. **`fee_collection_unsupported`.** Bitget's router can only pay a fee through its partner `feeRate` to a recipient
   configured in the Bitget portal (`feeRecipientAddress`). LJ decided (2026-12-10) the fee is charged like Jupiter's
   and not through Bitget's partner fee, so we send `feeRate=0`, and then no instruction pays our fee wallet. Adding our
   own transfer to the fee wallet's account is not allowed: `assertNoDirectFeeWalletInstructions` refuses it (Phantom
   shows a direct transfer to the fee wallet as "Request blocked"), and the spot swap also refuses any instruction that
   references the fee wallet. Without a decision there is no way to charge the fee on a Bitget route.
2. **`router_not_allowlisted`.** `s7SunwrPG5SbViEKiViaDThPRJxkkTrNx2iRPN3exNC` is not in `ALLOWED_SWAP_PROGRAM_IDS`.

When both are cleared, the remaining work is wiring `fetchBitgetOrder` → `bitgetOrderRoute` → `bitgetRouteBlockers` into
`buildAndSimulateSpotSwap` next to the Jupiter leg (same intermediate-account checks, lookup-table validation, size
limit, simulation balance checks and confirmed-minimum check), with Jupiter as the fallback on any Bitget error.

## Bitget router review (2026-12-10)

Reviewed from unsigned `/pro/swap` orders for USDC → NVDAx (an unfunded address, and a read-only simulation with
`sigVerify: false` for a public funded address). Re-run with `scripts/bitget-route-review.ts`.

- **Programs.** Top level: `ComputeBudget111…` and the router `s7SunwrPG5SbViEKiViaDThPRJxkkTrNx2iRPN3exNC` only. The
  router CPIs into the ATA program (creates the output account), SPL Token / Token-2022, and the venues it routes
  through (seen: Byreal `REALQqNE…`, Raydium CLMM `CAMMCzo5…`, Meteora DLMM `LBUZKhRx…`, and `3TK9D8ao…`, which we have not identified).
- **Upgradeability.** Upgradeable (BPF upgradeable loader); upgrade authority `22WRsfxoB9A6ctwD7735eyYxJidWsVbSvXQKcPAtaywB`,
  a plain system account (not a program-owned multisig PDA as far as on-chain data shows). Bitget can change the program
  at any time with one key.
- **Signers.** Only the wallet (also fee payer); one required signature. No Bitget co-signature in Instruction Mode
  (`signBgwSolTx` exists for a separate fee-exempt flow we do not use).
- **Wallet accounts written.** The wallet (rent for the output account, network fee), its USDC account (debited the
  input), its NVDAx account (created if missing, credited). No `Approve` / delegate instruction and no close-authority
  change at the top level; the router moves the input with the wallet's signature inside the same instruction.
- **Other writable accounts.** Router state `Dh6ji16D…` (owned by the router), a router vault `35dszeQQ…` with its
  USDC / NVDAx accounts, Bitget's fee account `3G793TQ7…` (and a second system account `4iZ2v3rJ…` with a USDC
  account), and the venues' pools, vaults and observation accounts.

Recommendation: **do not add it to `ALLOWED_SWAP_PROGRAM_IDS` now.** It is technically compatible (wallet-only signer,
own accounts, simulation passes), but (1) adding it changes nothing until the fee blocker is resolved, (2) the router is
upgradeable by a single key, so allowlisting it trusts Bitget's key with users' swap inputs in our transactions, and
(3) the route is opaque (one instruction, ~74 accounts), so our checks rely entirely on the simulation balance checks.
If LJ decides to execute through Bitget, allowlist it together with the fee decision and keep the simulation checks.

## Not in scope

Only the homepage Buy is considered. Open, add-liquidity input swaps, compound, withdraw and the SOL swap step build
Jupiter instructions into SoFinance's own atomic transactions and stay Jupiter-only; each would need the same fee and
allowlist decisions plus its own route mapping.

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

`scripts/bitget-route-review.ts [wallet] [usdc]` requests one Bitget order (creates an order id, sends nothing on chain),
prints its programs, signer and writable accounts, Bitget's fee and the execution blockers, and with a funded public
address simulates the unsigned transaction without signatures.
