# Swap quote source (Jupiter / Bitget Wallet)

Server-only setting that adds Bitget Wallet's Swap API as a second swap provider next to Jupiter.
Default is Jupiter only; with the default nothing changes and no Bitget request is made.

## Structure

Quoting and building a swap go through one interface, `SwapProvider`
(`packages/engine/src/swap/quote-source/types.ts`). A request is provider-neutral: mints, amount, fee bps,
optional route shaping, and, when building, the wallet and its token accounts. Adapters that do not use a
field ignore it. Fee handling, order freshness, the compute-unit cap, and the fee window stay inside the adapter.
The build reports them as `feeCollection`, `assertSignable`, `capComputeUnitPrice`, and `checkTokenControl`.

`swapProviders()` in `registry.ts` is the list the selector uses. Jupiter is the fallback (`fallback: true`).
Bitget is registered next to it. Adding a provider means implementing `SwapProvider` and returning it from
`swapProviders()`; the Buy flow does not change.

- **Jupiter** (`createJupiterSwapProvider`) charges `platformFeeBps` and calls the existing `quoteRoute` / `buildRoute`.
- **Bitget** (`createBitgetSwapProvider`) charges the partner `feeRate` (JSON number `0.001` at 10 bps). `build`
  applies the quote's slippage floor, creates the v0 order, maps it, and applies the partner-fee blockers.
  `ready()` is false without credentials or when an execution blocker stands, and then no request is made.
- **Selection.** `selectSwapExecution` takes that list. The source `jupiter` builds only the fallback and does not
  call the others. Another id builds that provider and, on any failure, the fallback. `best` builds the fallback
  and quotes every other ready provider; it builds one only when `canBuild` is true and the output is strictly
  larger (or the fallback failed). Ties keep the fallback. `selectSwapQuote` is the quote record behind the
  background comparison log (Jupiter output, Bitget output, bps).

The homepage Buy (`buildAndSimulateSpotSwap`) is the only caller of `selectSwapExecution`, so it is the only flow
that can execute a non-fallback provider. It passes the wallet accounts and simulates whichever build comes back.
The fallback transaction is still the Jupiter Buy (route retries, output account, quote-changed check), because
that is the transaction Jupiter signs today.

Open, add-liquidity, withdraw swaps, the SOL swap step, and Byreal / Orca compound rebalance call `feeSwapLeg`,
which asks `fallbackSwapProvider()` and does not read `SWAP_QUOTE_SOURCE`. A non-USDC fee conversion
(`collectSwapFee`) does the same. Neither constructs a provider itself.

Left on their existing builders, because moving them would change the transaction:

- **Raydium compound** builds a native `swap_v2` through the position's own pool (`buildCompoundSwapPlan`) so harvest, swap, and add fit one packet. That instruction is not a Jupiter or Bitget route.
- **Exit conversion** (`buildExitSwapLeg`) quotes with the compact Jupiter client and requests swap instructions with an explicit fee account. Folding it into `buildRoute` would change that withdrawal transaction.

Token USD prices stay on the Jupiter Price API and are not part of this interface.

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
- `best`: Jupiter is built and Bitget is quoted in parallel. The Jupiter promise is settled as soon as it is created,
  so a Jupiter rejection while Bitget is in flight is not an unhandled rejection. Bitget is executed when its quote is
  executable and either Jupiter failed or Bitget's output is strictly larger. Ties keep Jupiter. If Bitget then fails
  and Jupiter succeeded, the Buy keeps the Jupiter transaction. If both fail, the Jupiter error is raised.

## What the homepage Buy does

The quote shown to the user (`quoteSpotSwap`, `/api/spot-swap-quote`) stays Jupiter. That output is the minimum the
Buy confirms. With `bitget` or `best`, the quote still asks Bitget in the background and logs one comparison line
(`context: "spot-swap-quote"`). Execution happens later, only in `buildAndSimulateSpotSwap`, through `selectSwapExecution`:

```json
{"swapQuoteSource":true,"context":"spot-swap-build","source":"bitget","executed":"bitget"}
```

`executed` is `jupiter` when Bitget is not selected, not executable, or the order/simulation fails (`bitgetFailure`:
`not_configured`, `rate_limited`, `timeout`, `aborted`, `http`, `api_error`, `invalid_response`, `network`, or the
build error code). No key, secret, signature or wallet is logged. Open, add-liquidity, withdraw, the SOL swap step,
and Byreal / Orca compound still build through the Jupiter adapter only. Raydium compound and exit conversion stay on
their existing builders (see Structure).

## Fees

Jupiter routes are unchanged: 10 bps (`DEFAULT_SWAP_FEE_BPS`) paid by Jupiter `platformFeeBps` into the fee wallet's
pre-created input-mint account.

Bitget routes use the partner fee Bitget confirmed on 2026-12-11 (Skye): `feeRate` `0.001` (10 bps / 10_000, a JSON
number, not a string) with `feeRecipientEnabled: true` and `feeRecipientAddress` set to `SOFINANCE_FEE_WALLET` (the
main address, not the ATA). A JSON string is rejected (`error_code` 80006, `invalid field type: feeRate`). Bitget
sends that partner fee to the whitelisted wallet and takes 0% of it. The fee arrives in the input/native token.
The quote and the order both send the **full** input (we do not also subtract `computeSwapFee`; that would charge the
fee twice). Bitget adds its own 3 bps on top of the 10 bps partner fee (about 13 bps total). On a live order the
reported `swapFee.feeRate` was `0.0013`; 0.2 USDC split 199 raw units to us and 61 to Bitget. That 3 bps stays
separate from the partner fee we quote.

`assertNoDirectFeeWalletInstructions` still refuses a separate transfer instruction to the fee wallet. The partner fee
is collected inside the router instruction. The mapped swap must still list our fee wallet or its input-mint ATA
(`swapFeeRecipientAta`) as writable. Copying `feeRate` off our own request is not a check. When Bitget echoes
`feeRate`, `feeRecipientAddress`, or `feeAmount`, each present field must match; a missing echo is not itself a
failure, because the public order response does not document those fields.

Simulation is the amount check. The quoted fee stays `floor(amount * 10 / 10_000)`; we do not lower it. For a USDC
buy the fee wallet's USDC account must increase by `feeAmount` or `feeAmount - 1` raw units. A live review on
2026-12-14 (fee wallet whitelisted, nothing sent) saw the credit one raw unit short: 0.2 USDC expected 200 received
199, 0.234567 USDC expected 234 received 233, 0.1 USDC expected 100 received 99. A quoted fee of 1 raw unit
accepts only 1; a credit of 0 fails closed. Anything below that floor or above `feeAmount` fails closed to Jupiter. A native-SOL input uses the same window on the fee wallet's lamports and
is not used for USDC. A SOL credit is not accepted as the USDC fee. `scripts/bitget-route-review.ts` prints expected
versus received and exits non-zero when the simulated credit is outside that window.

A missing `SOFINANCE_FEE_WALLET`, a fee of 0 bps, a swap that does not write the fee wallet or its ATA, or an echoed
fee that disagrees, fails closed (`partner_fee_not_applied`) and the Buy uses Jupiter. No Bitget order is requested
when the wallet or the rate is missing. An order that comes back without the writable fee account is discarded.

## Execution

LJ approved execution on 2026-12-14 (00:07 Taipei) for the homepage Buy only. `selectSwapExecution` asks the Bitget
adapter to build the v0 order when the source is `bitget` or `best` and the route is executable, then the Buy simulates it:

1. Quote (unless `best` already has one) and order (`/pro/swap`, v0, `rich`, `wei`, partner `feeRate`, slippage =
   `SLIPPAGE_BPS`, `toMinAmount` = the larger of the confirmed Jupiter minimum and the quote minus slippage).
2. `bitgetOrderRoute` refuses more than one swap instruction, a token Approve / SetAuthority / ApproveChecked, any
   signer other than the wallet, a minimum below the confirmed minimum, and a swap that does not write the wallet's
   own input and output accounts.
3. `bitgetRouteBlockers` requires the swap instruction to write the fee wallet or its input-mint ATA, refuses an echoed
   fee that disagrees, requires the allowlist, and requires `assertBitgetOrderFresh` (at least 45 s left of the 120 s
   deadline), checked again after simulation.
4. Compute-budget instructions plus the router instruction only. Lookup tables, transaction size, wallet-only signer,
   no direct fee-wallet transfer, and the same unselected-token-account guard as Jupiter. Every
   `SetComputeUnitPrice` (`data[0] === 3`) is capped so `ceil(units * price / 1_000_000)` stays within
   `BITGET_PRIORITY_FEE_CAP_LAMPORTS` (0.01 SOL, the wallet priority-fee ceiling). A price already under the cap is
   left unchanged. Malformed price data is refused.
5. Simulation: wallet USDC debited by the full input, output at least the minimum, SOL debit within rent plus
   headroom, and the fee wallet's USDC account increased by the 10 bps fee or one raw unit less, and by at least 1 raw unit. The user's USDC account and
   output account are decoded before and after the simulation. A new or changed `delegate` or `closeAuthority`
   (including one set by CPI) fails closed. An authority that was already set and is unchanged is allowed. The
   measured compute-unit limit replaces Bitget's limit.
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
  change at the top level. After simulation the Buy also decodes the user's input and output token accounts and
  refuses a delegate or close authority that was not already there, because the router can set those by CPI.
- **Other writable accounts.** Router state `Dh6ji16D…` (owned by the router), a router vault `35dszeQQ…` with its
  USDC / NVDAx accounts, Bitget's fee account `3G793TQ7…` (and a second system account `4iZ2v3rJ…` with a USDC
  account), and the venues' pools, vaults and observation accounts.

LJ approved allowlisting the router on 2026-12-14 together with the partner-fee decision, for homepage Buy execution.
The program stays upgradeable by one key and the route stays one opaque instruction, so the Buy still refuses any
other signer and still requires the simulation balance checks above. Re-run the review with
`scripts/bitget-route-review.ts` (it sends `feeRate` `0.001` as a JSON number and requires `SOFINANCE_FEE_WALLET`).

## Not in scope

Bitget execution is still only the homepage Buy. The flows above ask the fallback provider, so a later change can
register a different fallback without editing them, but this change does not enable Bitget for them. Each would
need the same fee and allowlist decisions plus its own route mapping. Raydium compound and exit conversion are
not behind the adapter; moving either one would change the transaction those flows sign. Token USD prices are
unchanged.

`feeSwapLeg` still returns the route object composed transactions already embed, and its public argument for a
reused quote is that same route type. The background comparison log is still one Jupiter amount and one Bitget
amount; that record is the log line, not the Buy selector.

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
