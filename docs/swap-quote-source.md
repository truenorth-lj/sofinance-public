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

- `jupiter`: today's behaviour, Jupiter only. The homepage Buy build does not call Bitget.
- `bitget`: the homepage Buy build executes a Bitget order when it is executable; any Bitget failure falls back to Jupiter.
- `best`: Jupiter is built and Bitget is quoted in parallel. Bitget is executed only when its quote output is strictly
  larger; ties and any Bitget failure keep the Jupiter transaction.

## What the homepage Buy does

The quote shown to the user (`quoteSpotSwap`, `/api/spot-swap-quote`) stays Jupiter. That output is the minimum the
Buy confirms. With `bitget` or `best`, the quote still asks Bitget in the background and logs one comparison line
(`context: "spot-swap-quote"`). Execution happens later, only in `buildAndSimulateSpotSwap`:

```json
{"swapQuoteSource":true,"context":"spot-swap-build","source":"bitget","executed":"bitget"}
```

`executed` is `jupiter` when Bitget is not selected, not executable, or the order/simulation fails (`bitgetFailure`:
`not_configured`, `rate_limited`, `timeout`, `aborted`, `http`, `api_error`, `invalid_response`, `network`, or the
build error code). No key, secret, signature or wallet is logged. Open, add-liquidity, compound, withdraw and the SOL
swap step are unchanged and stay Jupiter-only.

## Fees

Jupiter routes are unchanged: 10 bps (`DEFAULT_SWAP_FEE_BPS`) paid by Jupiter `platformFeeBps` into the fee wallet's
pre-created input-mint account.

Bitget routes use the partner fee Bitget confirmed on 2026-12-11 (Skye): `feeRate` `"0.001"` (10 bps / 10_000) with
`feeRecipientEnabled: true` and `feeRecipientAddress` set to `SOFINANCE_FEE_WALLET` (the main address, not the ATA).
Bitget sends that full 10 bps to the whitelisted wallet and takes 0% of it. The fee arrives in the input/native token.
The quote and the order both send the **full** input (we do not also subtract `computeSwapFee`; that would charge the
fee twice). Bitget's own platform fee stays inside its output: about 3 bps (`swapFee.feeRate` `"0.0003"`), separate
from the partner fee.

`assertNoDirectFeeWalletInstructions` still refuses a separate transfer instruction to the fee wallet. The partner fee
is collected inside the router instruction, so the Jupiter fee ATA is not a writable swap account and its balance must
not move in simulation (`feeCollection: "partner"`).

A missing `SOFINANCE_FEE_WALLET`, a fee of 0 bps, or an order whose recorded partner fee does not match the wallet,
the rate and the amount, fails closed (`partner_fee_not_applied`) and the Buy uses Jupiter. No Bitget order is
requested in that case.

## Execution

LJ approved execution on 2026-12-14 (00:07 Taipei) for the homepage Buy only. `buildAndSimulateSpotSwap` builds the
Bitget v0 transaction when the source is `bitget` or `best` and the route is executable:

1. Quote (unless `best` already has one) and order (`/pro/swap`, v0, `rich`, `wei`, partner `feeRate`, slippage =
   `SLIPPAGE_BPS`, `toMinAmount` = the larger of the confirmed Jupiter minimum and the quote minus slippage).
2. `bitgetOrderRoute` refuses more than one swap instruction, a token Approve / SetAuthority / ApproveChecked, any
   signer other than the wallet, a minimum below the confirmed minimum, and a swap that does not write the wallet's
   own input and output accounts.
3. `bitgetRouteBlockers` requires the partner fee, the allowlist, and `assertBitgetOrderFresh` (at least 45 s left of
   the 120 s deadline), checked again after simulation.
4. Compute-budget instructions plus the router instruction only. Lookup tables, transaction size, wallet-only signer,
   no direct fee-wallet transfer, and the same unselected-token-account guard as Jupiter.
5. Simulation: wallet USDC debited by the full input, output at least the minimum, SOL debit within rent plus
   headroom, and the Jupiter fee ATA unchanged. The measured compute-unit limit replaces Bitget's limit.
6. Any error, timeout, rate limit or blocker discards the Bitget transaction and builds Jupiter instead.

`bitgetExecutionBlockers()` is empty when the fee wallet is configured at a positive bps and the router is allowlisted.
The router `s7SunwrPG5SbViEKiViaDThPRJxkkTrNx2iRPN3exNC` is in `ALLOWED_SWAP_PROGRAM_IDS` (LJ, 2026-12-14).

## Bitget router review (2026-12-10, allowlisted 2026-12-14)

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

LJ approved allowlisting the router on 2026-12-14 together with the partner-fee decision, for homepage Buy execution.
The program stays upgradeable by one key and the route stays one opaque instruction, so the Buy still refuses any
other signer and still requires the simulation balance checks above. Re-run the review with
`scripts/bitget-route-review.ts` (it now sends `feeRate` `"0.001"` and requires `SOFINANCE_FEE_WALLET`).

## Not in scope

Only the homepage Buy is considered. Open, add-liquidity input swaps, compound, withdraw and the SOL swap step build
Jupiter instructions into SoFinance's own atomic transactions and stay Jupiter-only; each would need the same fee and
allowlist decisions plus its own route mapping.

## Cost and limits (paid-service cost guard)

- No public per-request price for the Bitget Wallet Swap API; keys are created self-serve in the portal.
- The test key is limited to **1 request per second**. The client claims one slot per 1.1 s **per lane** (quote and
  order are separate) and **skips** (never queues or retries) a second call on the same lane, logging `rate_limited`
  and using Jupiter. HTTP 429 does the same.
- Bitget is called only when `SWAP_QUOTE_SOURCE` is `bitget` or `best`, and only for the homepage Buy quote comparison
  and, when selected, one order during the Buy build. Never in CI or unit tests (all mocked), health checks or retry loops.
- Estimate: one quote per Buy quote request, plus one order when the build executes Bitget. A second quote or a second
  order inside the same 1.1 s window is skipped.

## Manual comparison

`scripts/swap-quote-compare.ts` runs the same adapters read-only (no wallet, no transaction, no order):

```bash
set -a; . /path/to/.env.bitget; set +a
E2E_KEYLESS_JUPITER=1 node --import tsx scripts/swap-quote-compare.ts   # or with JUPITER_API_KEY set
```

`scripts/bitget-route-review.ts [wallet] [usdc]` requests one Bitget order (creates an order id, sends nothing on chain),
prints its programs, signer and writable accounts, Bitget's fee and the execution blockers, and with a funded public
address simulates the unsigned transaction without signatures.
