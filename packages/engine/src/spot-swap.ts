// In-app spot buy: USDC -> one allowlisted tokenized-stock mint, in a single
// transaction signed only by the user's wallet. Default (SWAP_QUOTE_SOURCE unset or
// jupiter): CU limit, (output ATA), Jupiter swap. The 10 bps protocol fee is
// Jupiter's input-mint (USDC) platform fee inside the swap, into the fee wallet's
// pre-created USDC account (feeSwapLeg `inputFee`), exactly as on open.
// There is no direct transfer to the fee wallet.
//
// SWAP_QUOTE_SOURCE=bitget|best can build a Bitget v0 order instead, only for this
// homepage Buy. The same 10 bps is Bitget's partner feeRate (JSON number 0.001) to the main
// fee wallet. Simulation accepts that USDC landing in the fee wallet's USDC account at
// feeAmount or one raw unit below it, and at least 1 raw unit. Bitget adds its own 3 bps on top (about 13 bps total).
// Any Bitget failure falls back to the Jupiter build below.
//
// On top of the shared route checks, the server simulation must show:
// Jupiter fee account +feeAmount exactly, or a Bitget credit of at least 1 and at most one below feeAmount,
// user USDC -amount, output >= minOut, and only the wallet
// signs. A Bitget swap must also leave the user's USDC and output accounts with the
// same delegate and close authority they had before. Any mismatch fails closed and
// nothing is returned to sign.
import {
  createAssociatedTokenAccountIdempotentInstruction, getAssociatedTokenAddressSync,
  TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID, unpackAccount, unpackMint,
} from "@solana/spl-token";
import { ComputeBudgetProgram, PublicKey, type AccountInfo, type Connection, type TransactionInstruction, type VersionedTransaction } from "@solana/web3.js";
import { parseTokenAmount } from "./amount";
import { NATIVE_SOL_MINT, SLIPPAGE_BPS, USDC_MINT } from "./ids";
import { stampPreparedBlockhash } from "./fresh-blockhash";
import { JUPITER_MAX_ACCOUNTS, withJupiterRouteRetries, type JupiterRouteConstraints } from "./jupiter-route-retry";
import { assertOpenTransactionSize, compactAtaInstructions, compileCompactOpenTransaction, openLookupTableReader } from "./open-transaction";
import { defaultRpcConnection, rpcConnection } from "./rpc";
import { estimateFeeForMessage, OPEN_FEE_ESTIMATE_MESSAGE } from "./rpc/fee-estimate";
import { associatedTokenAccountRents } from "./token-account-rent";
import { mintBlockReasons, poolMintIssues } from "./token-safety";
import { validateRouteTables } from "./transaction-helpers";
import { atomicComputeUnitLimitInstruction, measuredComputeUnitLimit } from "./transaction-limits";
import { assertNoDirectFeeWalletInstructions, computeSwapFee, readSwapFeeConfig, swapFeeRecipientAta } from "./swap/fee";
import { instruction, rejectUnselectedWalletTokenWrites, swapRouteInstructions, verifyIntermediateAccounts, type IntermediateAccount } from "./swap/instructions";
import { JupiterNoRouteError, type BuildRoute } from "./swap/jupiter";
import { feeSwapLeg } from "./swap/leg";
import { compareSwapQuoteInBackground } from "./swap/quote-source";
import { readSwapQuoteSourceConfig } from "./swap/quote-source/config";
import { bitgetExecutionBlockers, bitgetPartnerFeeCreditMin, bitgetPartnerFeeCreditOk, bitgetRouteBlockers } from "./swap/quote-source/bitget/execution";
import { BitgetQuoteError, bitgetFailureReason } from "./swap/quote-source/bitget/errors";
import { fetchBitgetOrder } from "./swap/quote-source/bitget/order";
import { createBitgetQuoteProvider } from "./swap/quote-source/bitget/provider";
import { assertBitgetOrderFresh, BitgetRouteError, bitgetOrderRoute, capBitgetComputeUnitPrice, type BitgetRoute } from "./swap/quote-source/bitget/route";
import type { SwapQuote } from "./swap/quote-source/types";
import { shortAddress } from "./address";

export const USDC_DECIMALS = 6;
/** Base network fee for one signature; a wallet-added priority fee comes on top. */
export const SPOT_SWAP_BASE_FEE_LAMPORTS = 5_000;
/** SOL the simulated swap may debit beyond the output account rent: Jupiter
 * intermediate-account setup and fee headroom (same allowance as the SOL swap step). */
export const SPOT_SWAP_SOL_HEADROOM_LAMPORTS = 5_000_000n;
/** USDC amount used to probe whether a mint has a Jupiter route (1 USDC). */
export const SPOT_SWAP_ROUTE_PROBE_USDC = 1_000_000n;
/** PM cap: refuse to quote, build or select an issuer when Jupiter's reported
 * price impact is above 1%. Jupiter `priceImpactPct` is a fraction ("0.01" = 1%). */
export const SPOT_SWAP_MAX_PRICE_IMPACT_BPS = 100;
/** Extra room between the quote the user sees and the minimum they confirm, on top of the transaction's own slippage
 * (SLIPPAGE_BPS against the price when Buy is pressed). A price that moved less than this since the quote needs no new
 * confirmation; the user still receives at least the minimum shown. */
export const SPOT_SWAP_PRICE_BUFFER_BPS = 50;
/** What the user confirms, measured from the quote they see: the transaction's slippage plus the buffer (1.0%). */
export const SPOT_SWAP_CONFIRM_SLIPPAGE_BPS = SLIPPAGE_BPS + SPOT_SWAP_PRICE_BUFFER_BPS;

/**
 * The minimum shown with a route and confirmed by Buy: SPOT_SWAP_CONFIRM_SLIPPAGE_BPS below its quoted output, never
 * above the route's own on-chain minimum. A later route passes while its on-chain minimum stays at or above this.
 */
export function spotSwapConfirmMinOut(quotedOut: bigint, routeMinOut: bigint): bigint {
  const buffered = quotedOut * BigInt(10_000 - SPOT_SWAP_CONFIRM_SLIPPAGE_BPS) / 10_000n;
  return buffered < routeMinOut ? buffered : routeMinOut;
}
/** Jupiter-layer cap is opened up so the spot-swap check below (stricter) gives
 * the user a clear reason instead of the generic 5% error. */
const JUPITER_LAYER_IMPACT_BPS = 10_000;
const STATE_READ_ATTEMPTS = 3;

/** Jupiter token metadata for one mint, fetched by the caller (server-side,
 * cached, Jupiter token search API). The engine makes no metadata calls. */
export type SpotSwapJupiterMetadata = {
  /** Jupiter token name, e.g. "Tesla (Issuer) Tokenized Stock". */
  name?: string | null;
  /** Jupiter tags, e.g. ["verified", "stocks"]. */
  tags?: readonly string[];
};

/** One buyable token. Built by the caller from the token registry (xStocks list,
 * Jupiter metadata); matched by exact mint, never by symbol. */
export type SpotSwapToken = {
  mint: string;
  symbol: string;
  /** Underlying ticker, upper case (e.g. "TSLA"). */
  underlying: string;
  /** On the Backed xStocks list (preferred issuer, shown as "xStocks"). */
  xstocks: boolean;
  /** Required for non-xStocks tokens: they are eligible only with Jupiter's
   * "verified" tag and a non-empty Jupiter name (shown as the issuer name). */
  jupiter?: SpotSwapJupiterMetadata;
};
export type SpotSwapAllowlist = readonly SpotSwapToken[];

export type SpotSwapErrorCode =
  | "spot_swap_token_not_allowed" | "spot_swap_token_unavailable" | "spot_swap_allowlist_invalid"
  | "spot_swap_fee_not_configured" | "spot_swap_amount_too_small" | "spot_swap_insufficient_usdc"
  | "spot_swap_insufficient_sol" | "spot_swap_fee_mismatch" | "spot_swap_usdc_mismatch"
  | "spot_swap_min_out" | "spot_swap_signer" | "spot_swap_sol_debit" | "spot_swap_state_changed"
  | "spot_swap_simulation_failed" | "spot_swap_price_impact" | "spot_swap_quote_changed"
  | "spot_swap_delegate" | "spot_swap_close_authority";

/** New terms when the built route's minimum is below the one the user confirmed (`spot_swap_quote_changed`). */
export type SpotSwapChangedTerms = { quotedOut: string; minOut: string; priceImpactPct: string | null };

export class SpotSwapError extends Error {
  constructor(readonly code: SpotSwapErrorCode, message: string, readonly detail?: unknown) {
    super(message);
    this.name = "SpotSwapError";
  }
}

/** SOL the wallet needs besides the USDC: refundable output-account deposit
 * (only when the wallet has no account for this token yet) + network fee. */
export type SpotSwapSolRequirement = {
  outputAccountExists: boolean;
  /** Refundable when the token account is closed later. 0 when it already exists. */
  outputAccountRentLamports: string;
  networkFeeLamports: string;
  requiredLamports: string;
  walletLamports: string;
  sufficient: boolean;
};

export type SpotSwapSummary = {
  operation: "spot-swap";
  wallet: string;
  inputMint: typeof USDC_MINT;
  outputMint: string;
  outputSymbol: string;
  outputDecimals: number;
  outputProgram: string;
  outputAccount: string;
  issuerName: string;
  outputMintShort: string;
  xstocks: boolean;
  /** USDC raw the wallet spends, fee included. */
  amount: string;
  feeBps: number;
  /** USDC raw charged as protocol fee = floor(amount * feeBps / 10,000). */
  feeAmount: string;
  /** Fee wallet, shortened for display only. */
  feeWalletShort: string;
  quotedOut: string;
  minOut: string;
  priceImpactPct: string | null;
  /** Output-account increase in the server simulation. */
  simulatedOut: string;
  solRequirement: SpotSwapSolRequirement;
  sizeBytes: number;
  unitsConsumed: number;
  blockhash: string;
  lastValidBlockHeight: number;
  simulatedAt: number;
  expiresAt: number;
};

export { shortAddress };

function canonicalMint(value: string): string | null {
  try {
    const key = new PublicKey(value);
    return key.toBase58() === value ? value : null;
  } catch {
    return null;
  }
}

/** Reject malformed lists: non-canonical mints, USDC/SOL, duplicates, two xStocks for one stock. */
export function assertSpotSwapAllowlist(allowlist: SpotSwapAllowlist): void {
  const mints = new Set<string>();
  const xstocks = new Set<string>();
  for (const token of allowlist) {
    if (!canonicalMint(token.mint) || token.mint === USDC_MINT || token.mint === NATIVE_SOL_MINT) {
      throw new SpotSwapError("spot_swap_allowlist_invalid", `Allowlist contains an invalid mint (${token.symbol})`);
    }
    if (mints.has(token.mint)) throw new SpotSwapError("spot_swap_allowlist_invalid", `Allowlist repeats a mint (${token.symbol})`);
    mints.add(token.mint);
    if (!token.underlying || token.underlying !== token.underlying.toUpperCase()) {
      throw new SpotSwapError("spot_swap_allowlist_invalid", `Allowlist underlying must be upper case (${token.symbol})`);
    }
    if (token.xstocks) {
      if (xstocks.has(token.underlying)) throw new SpotSwapError("spot_swap_allowlist_invalid", `Two xStocks tokens for ${token.underlying}`);
      xstocks.add(token.underlying);
    }
  }
}

/** The allowlisted token for this exact mint, with its issuer name. A look-alike
 * mint (same symbol or name, different address) is refused, and so is a
 * non-xStocks token without Jupiter's "verified" tag and name. */
export function spotSwapTokenFor(allowlist: SpotSwapAllowlist, mint: string): SpotSwapToken & { issuerName: string } {
  assertSpotSwapAllowlist(allowlist);
  const canonical = canonicalMint(mint);
  const token = canonical ? allowlist.find((item) => item.mint === canonical) : undefined;
  if (!token) throw new SpotSwapError("spot_swap_token_not_allowed", "This token is not on the SoFinance stock token list");
  const issuer = spotSwapIssuer(token);
  if ("reason" in issuer) {
    throw new SpotSwapError("spot_swap_token_not_allowed", "This token is not verified for buying", { reason: issuer.reason });
  }
  return { ...token, issuerName: issuer.issuerName };
}

/** Price impact in basis points from Jupiter's fraction, or null when missing/invalid. */
export function spotSwapPriceImpactBps(priceImpactPct: unknown): number | null {
  if (typeof priceImpactPct !== "string" && typeof priceImpactPct !== "number") return null;
  if (typeof priceImpactPct === "string" && !priceImpactPct.trim()) return null;
  const impact = Number(priceImpactPct);
  return Number.isFinite(impact) && impact >= 0 ? impact * 10_000 : null;
}

/** Refuse a route whose reported price impact is above 1% (or not reported). */
export function assertSpotSwapPriceImpact(priceImpactPct: unknown): void {
  const bps = spotSwapPriceImpactBps(priceImpactPct);
  if (bps === null) {
    throw new SpotSwapError("spot_swap_price_impact", "We couldn't confirm a fair price for this amount, so nothing was prepared. Please try again.",
      { priceImpactPct: priceImpactPct ?? null });
  }
  if (bps > SPOT_SWAP_MAX_PRICE_IMPACT_BPS) {
    throw new SpotSwapError("spot_swap_price_impact",
      "There isn't enough trading liquidity to buy this amount without moving the price more than 1%. Try a smaller amount.",
      { priceImpactPct: String(priceImpactPct), maxBps: SPOT_SWAP_MAX_PRICE_IMPACT_BPS });
  }
}

export type SpotSwapRouteCheck = "ok" | "no_route" | "price_impact";

/** Whether Jupiter can fill USDC -> mint for `usdcRaw` with the protocol fee and
 * price impact at most 1%. Other Jupiter failures (outage, rate limit) throw. */
export async function spotSwapRouteCheck(outputMint: string, usdcRaw: bigint = SPOT_SWAP_ROUTE_PROBE_USDC): Promise<SpotSwapRouteCheck> {
  const { bps } = readSwapFeeConfig();
  try {
    const leg = await feeSwapLeg({ wallet: "", inputMint: USDC_MINT, outputMint, spend: usdcRaw, feeBps: bps, inputFee: true, build: false,
      maxPriceImpactBps: JUPITER_LAYER_IMPACT_BPS });
    if (!leg.route) return "no_route";
    assertSpotSwapPriceImpact(leg.route.priceImpactPct);
    return "ok";
  } catch (error) {
    if (error instanceof JupiterNoRouteError) return "no_route";
    if (error instanceof SpotSwapError && error.code === "spot_swap_price_impact") return "price_impact";
    throw error;
  }
}

export type SpotSwapIneligibleReason = "unverified" | "no_name";

/** Issuer name the UI shows next to the short mint: "xStocks" for xStocks tokens;
 * for other issuers the Jupiter name, only when Jupiter tags the token "verified".
 * Otherwise the reason the token is not eligible. */
export function spotSwapIssuer(token: SpotSwapToken): { issuerName: string } | { reason: SpotSwapIneligibleReason } {
  if (token.xstocks) return { issuerName: "xStocks" };
  if (!token.jupiter?.tags?.includes("verified")) return { reason: "unverified" };
  const name = token.jupiter.name?.trim();
  return name ? { issuerName: name } : { reason: "no_name" };
}

export type SpotSwapSkipReason = SpotSwapIneligibleReason | "no_route" | "price_impact";
export type SpotSwapSkipped = { mint: string; mintShort: string; reason: SpotSwapSkipReason };
export type SpotSwapSelection =
  | { status: "selected"; underlying: string; token: SpotSwapToken; mint: string; mintShort: string;
      issuerName: string; xstocks: boolean; skipped: SpotSwapSkipped[] }
  /** Nothing buyable for this stock (no eligible token, or none with a Jupiter
   * route): the UI shows no Buy button. Not an error. */
  | { status: "no_route"; underlying: string; skipped: SpotSwapSkipped[] };

/**
 * Which issuer's token a stock row buys (PM rule): the xStocks token when it has a
 * Jupiter route; otherwise the next eligible issuer token (list order) with a
 * route. "Has a route" means Jupiter fills `usdcRaw` (the amount the user wants;
 * default 1 USDC) with price impact at most 1%; a quote above 1% is skipped as
 * "price_impact". Non-xStocks tokens need Jupiter's "verified" tag and a Jupiter name,
 * and are skipped without a route probe otherwise.
 *
 * "No route" is returned as `{ status: "no_route" }`, not thrown: it is an expected
 * UI state (no Buy button). Quote/build keep the existing pattern of throwing
 * `JupiterNoRouteError`. Other probe failures (Jupiter down, rate limit) still throw,
 * so an outage is not mistaken for "not buyable". Probes run one at a time and stop
 * at the first route (Jupiter free tier).
 */
export async function selectSpotSwapToken(allowlist: SpotSwapAllowlist, underlying: string,
  options: { usdcRaw?: bigint; checkRoute?: (mint: string, usdcRaw: bigint) => Promise<SpotSwapRouteCheck> } = {}): Promise<SpotSwapSelection> {
  const usdcRaw = options.usdcRaw ?? SPOT_SWAP_ROUTE_PROBE_USDC;
  const checkRoute = options.checkRoute ?? spotSwapRouteCheck;
  assertSpotSwapAllowlist(allowlist);
  const ticker = underlying.toUpperCase();
  const candidates = allowlist.filter((token) => token.underlying === ticker);
  const ordered = [...candidates.filter((token) => token.xstocks), ...candidates.filter((token) => !token.xstocks)];
  const skipped: SpotSwapSkipped[] = [];
  for (const token of ordered) {
    const mintShort = shortAddress(token.mint);
    const issuer = spotSwapIssuer(token);
    if ("reason" in issuer) { skipped.push({ mint: token.mint, mintShort, reason: issuer.reason }); continue; }
    const route = await checkRoute(token.mint, usdcRaw);
    if (route !== "ok") { skipped.push({ mint: token.mint, mintShort, reason: route }); continue; }
    return { status: "selected", underlying: ticker, token, mint: token.mint, mintShort, issuerName: issuer.issuerName, xstocks: token.xstocks, skipped };
  }
  return { status: "no_route", underlying: ticker, skipped };
}

/** Why this mint cannot be bought now (empty = ok). Same Token-2022 rules as open:
 * paused, transfer fee, default-frozen, active hook, non-finite ScaledUiAmount multiplier,
 * unsupported extensions. */
export function spotSwapMintIssues(mintAddress: PublicKey, info: AccountInfo<Buffer> | null): { program: PublicKey; decimals: number; issues: string[] } {
  if (!info || !(info.owner.equals(TOKEN_PROGRAM_ID) || info.owner.equals(TOKEN_2022_PROGRAM_ID))) {
    throw new SpotSwapError("spot_swap_token_unavailable", "Token mint does not exist or is not an SPL / Token-2022 mint");
  }
  const mint = unpackMint(mintAddress, info, info.owner);
  const issues = [...new Set([...mintBlockReasons(mint), ...poolMintIssues(mint)])];
  return { program: info.owner, decimals: mint.decimals, issues };
}

type Balances = { slot: number; lamports: bigint; usdc: bigint; output: bigint; fee: bigint };

function tokenBalance(address: PublicKey, info: AccountInfo<Buffer> | null, program: PublicKey, owner: PublicKey, mint: PublicKey,
  required: boolean, label: string): bigint {
  if (!info) {
    if (required) throw new SpotSwapError("spot_swap_simulation_failed", `${label} account does not exist`);
    return 0n;
  }
  if (!info.owner.equals(program)) throw new SpotSwapError("spot_swap_simulation_failed", `${label} account program mismatch`);
  const account = unpackAccount(address, info, program);
  if (!account.owner.equals(owner) || !account.mint.equals(mint)) throw new SpotSwapError("spot_swap_simulation_failed", `${label} account owner or mint mismatch`);
  if (!account.isInitialized || account.isFrozen) throw new SpotSwapError("spot_swap_simulation_failed", `${label} account is frozen or uninitialized`);
  return account.amount;
}

type SimAccount = { data: string[]; owner: string; lamports: number; executable: boolean; rentEpoch?: number } | null | undefined;
function simInfo(account: SimAccount): AccountInfo<Buffer> | null {
  if (!account || !account.data?.[0] && account.lamports === 0) return null;
  return { data: Buffer.from(account.data?.[0] ?? "", "base64"), owner: new PublicKey(account.owner), lamports: account.lamports,
    executable: account.executable, rentEpoch: account.rentEpoch ?? 0 };
}

export type TokenAccountControl = { delegate: string | null; closeAuthority: string | null };

/** Delegate and close authority on a token account. A missing account has neither. */
export function readTokenAccountControl(address: PublicKey, info: AccountInfo<Buffer> | null, program: PublicKey): TokenAccountControl {
  if (!info || info.data.length < 165) return { delegate: null, closeAuthority: null };
  const account = unpackAccount(address, info, program);
  return { delegate: account.delegate?.toBase58() ?? null, closeAuthority: account.closeAuthority?.toBase58() ?? null };
}

/** A swap may not set or change a delegate or close authority. An authority that was already there may stay. */
export function assertTokenControlUnchanged(label: string, before: TokenAccountControl, after: TokenAccountControl) {
  if (before.delegate !== after.delegate) {
    throw new SpotSwapError("spot_swap_delegate", `${label} delegate changed during the swap`, { before: before.delegate, after: after.delegate });
  }
  if (before.closeAuthority !== after.closeAuthority) {
    throw new SpotSwapError("spot_swap_close_authority", `${label} close authority changed during the swap`, { before: before.closeAuthority, after: after.closeAuthority });
  }
}

/**
 * Exact post-simulation checks (pure). Throws on the first violation:
 * - Jupiter: the fee account must gain the quoted fee exactly, `floor(amount * bps / 10_000)`;
 * - Bitget (`partner`): the fee credit must be `feeAmount` or one raw unit below it, and at least 1.
 *   A quoted fee of 1 accepts only 1. The quoted fee is not reduced. Bitget adds its own 3 bps on top
 *   (about 13 bps total);
 * - Bitget (`partner` + `native`): that same window applies to lamports on the fee wallet, because the
 *   input is SOL. A SOL credit is not accepted as the fee on a USDC buy;
 * - user USDC decrease must equal the entered amount exactly;
 * - output increase must be at least the route's minimum;
 * - SOL debit must stay within the output-account rent plus headroom.
 */
export function verifySpotSwapSimulation(input: {
  amount: bigint; feeAmount: bigint; minOut: bigint; maxSolDebit: bigint;
  pre: Omit<Balances, "slot">; post: Omit<Balances, "slot">;
  /** `partner`: Bitget collects the fee inside its router. At least 1 raw unit, through `feeAmount`. */
  feeCollection?: "ata" | "partner";
  /** `native` only when the swapped input is SOL. Homepage Buy is USDC, so the fee is the USDC account. */
  partnerFeeKind?: "token" | "native";
  nativeFeeLamports?: { pre: bigint; post: bigint };
}) {
  const { pre, post } = input;
  const nativePartner = input.feeCollection === "partner" && input.partnerFeeKind === "native";
  const feeReceived = nativePartner
    ? (input.nativeFeeLamports?.post ?? 0n) - (input.nativeFeeLamports?.pre ?? 0n)
    : post.fee - pre.fee;
  const partner = input.feeCollection === "partner";
  const feeOk = partner ? bitgetPartnerFeeCreditOk(feeReceived, input.feeAmount) : feeReceived === input.feeAmount;
  if (!feeOk) {
    throw new SpotSwapError("spot_swap_fee_mismatch", partner
      ? "Simulated Bitget swap did not pay the partner fee"
      : "Simulated protocol fee does not equal the quoted fee",
      { quoted: input.feeAmount.toString(), simulated: feeReceived.toString(), ...(partner ? { accepted: `${bitgetPartnerFeeCreditMin(input.feeAmount)}..${input.feeAmount}` } : {}) });
  }
  const usdcSpent = pre.usdc - post.usdc;
  if (usdcSpent !== input.amount) {
    throw new SpotSwapError("spot_swap_usdc_mismatch", "Simulated USDC spend does not equal the entered amount",
      { entered: input.amount.toString(), simulated: usdcSpent.toString() });
  }
  const received = post.output - pre.output;
  if (received < input.minOut) {
    throw new SpotSwapError("spot_swap_min_out", "Simulated swap delivered less than the minimum output",
      { minOut: input.minOut.toString(), simulated: received.toString() });
  }
  const solDebit = pre.lamports - post.lamports;
  if (solDebit > input.maxSolDebit) {
    throw new SpotSwapError("spot_swap_sol_debit", "Simulated swap debits more SOL than expected", { solDebit: solDebit.toString() });
  }
  return { feeReceived, usdcSpent, received, solDebit };
}

/** Exactly one required signature, and it is the wallet as fee payer. */
export function assertWalletOnlySigner(transaction: VersionedTransaction, wallet: PublicKey) {
  const { header, staticAccountKeys } = transaction.message;
  if (header.numRequiredSignatures !== 1 || !staticAccountKeys[0]?.equals(wallet)) {
    throw new SpotSwapError("spot_swap_signer", "Spot swap must require only the wallet signature");
  }
}

type Context = {
  connection: Connection; wallet: PublicKey; outputMint: PublicKey; outputProgram: PublicKey;
  usdcAta: PublicKey; outputAta: PublicKey; feeAta: PublicKey; feeWallet: PublicKey;
};

async function readBalances(ctx: Context, minContextSlot?: number): Promise<Balances & { raw: (AccountInfo<Buffer> | null)[] }> {
  const { context, value } = await ctx.connection.getMultipleAccountsInfoAndContext(
    [ctx.wallet, ctx.usdcAta, ctx.outputAta, ctx.feeAta], { commitment: "confirmed", ...(minContextSlot ? { minContextSlot } : {}) });
  const usdc = new PublicKey(USDC_MINT);
  return {
    slot: context.slot,
    lamports: BigInt(value[0]?.lamports ?? 0),
    usdc: tokenBalance(ctx.usdcAta, value[1] ?? null, TOKEN_PROGRAM_ID, ctx.wallet, usdc, false, "USDC"),
    output: tokenBalance(ctx.outputAta, value[2] ?? null, ctx.outputProgram, ctx.wallet, ctx.outputMint, false, "Output"),
    fee: tokenBalance(ctx.feeAta, value[3] ?? null, TOKEN_PROGRAM_ID, ctx.feeWallet, usdc, true, "Protocol fee"),
    raw: value,
  };
}

const sameBalances = (a: Balances, b: Balances) => a.lamports === b.lamports && a.usdc === b.usdc && a.output === b.output && a.fee === b.fee;

/** Simulate and read the exact pre/post balances. Pre-state is read before and
 * re-read after the simulation; if anything moved in between (e.g. another
 * user's fee landed), the delta is ambiguous, so retry, then fail closed. */
async function simulateWithBalances(ctx: Context, transaction: VersionedTransaction, intermediates: IntermediateAccount[]) {
  const addresses = [ctx.wallet, ctx.usdcAta, ctx.outputAta, ctx.feeAta].map((key) => key.toBase58());
  const extra = intermediates.map((item) => item.address);
  for (let attempt = 0; attempt < STATE_READ_ATTEMPTS; attempt++) {
    const pre = await readBalances(ctx);
    const simulation = await ctx.connection.simulateTransaction(transaction, {
      sigVerify: false, replaceRecentBlockhash: true, commitment: "confirmed", minContextSlot: pre.slot,
      accounts: { encoding: "base64", addresses: [...addresses, ...extra] },
    });
    if (simulation.value.err) {
      throw new SpotSwapError("spot_swap_simulation_failed", `Spot swap simulation failed: ${JSON.stringify(simulation.value.err)}`);
    }
    const after = await readBalances(ctx, simulation.context.slot);
    if (!sameBalances(pre, after)) continue;
    const accounts = simulation.value.accounts ?? [];
    if (accounts.length !== addresses.length + extra.length) throw new SpotSwapError("spot_swap_simulation_failed", "Simulation did not return account state");
    verifyIntermediateAccounts(intermediates, [...addresses, ...extra], accounts, ctx.wallet);
    const usdc = new PublicKey(USDC_MINT);
    const post = {
      lamports: BigInt(accounts[0]?.lamports ?? 0),
      usdc: tokenBalance(ctx.usdcAta, simInfo(accounts[1]), TOKEN_PROGRAM_ID, ctx.wallet, usdc, false, "USDC"),
      output: tokenBalance(ctx.outputAta, simInfo(accounts[2]), ctx.outputProgram, ctx.wallet, ctx.outputMint, true, "Output"),
      fee: tokenBalance(ctx.feeAta, simInfo(accounts[3]), TOKEN_PROGRAM_ID, ctx.feeWallet, usdc, true, "Protocol fee"),
    };
    return { pre, post, unitsConsumed: simulation.value.unitsConsumed ?? 0, preRaw: pre.raw, postAccounts: accounts };
  }
  throw new SpotSwapError("spot_swap_state_changed", "Balances changed during the swap check; please try again");
}

function settle<T>(promise: Promise<T>): Promise<{ ok: true; value: T } | { ok: false; reason: unknown }> {
  return promise.then(value => ({ ok: true as const, value }), (reason: unknown) => ({ ok: false as const, reason }));
}

type SpotSwapBuild = {
  connection: Connection; walletAddress: string; wallet: PublicKey;
  token: ReturnType<typeof spotSwapTokenFor>;
  feeConfig: { wallet: PublicKey; bps: number };
  amount: bigint; feeAmount: bigint; outputMint: PublicKey;
  usdcAta: PublicKey; outputAta: PublicKey; feeAta: PublicKey;
  mint: { program: PublicKey; decimals: number };
  ctx: Context; outputRent: bigint;
  requirement: (networkFee: bigint, simulatedDebit?: bigint) => SpotSwapSolRequirement;
  minOutAtLeast?: bigint;
};

function bitgetBuildFailure(error: unknown): string {
  if (error instanceof BitgetRouteError) return error.reason;
  if (error instanceof BitgetQuoteError) return error.reason;
  if (error instanceof SpotSwapError) return error.code;
  return bitgetFailureReason(error);
}

function logBitgetBuild(source: string, executed: "bitget" | "jupiter", failure?: string) {
  // eslint-disable-next-line no-console -- provider id and failure only; no key, secret, or wallet
  console.info(JSON.stringify({
    swapQuoteSource: true, context: "spot-swap-build", source, executed, ...(failure ? { bitgetFailure: failure } : {}),
    ...(executed === "bitget" ? { bitgetOwnFeeBps: 3, totalFeeBps: 13 } : {}),
  }));
}

async function quoteBitgetSpotSwap(input: { outputMint: string; amount: bigint; feeBps: number }): Promise<SwapQuote> {
  const config = readSwapQuoteSourceConfig();
  if (!config.bitget) throw new BitgetQuoteError("not_configured", "BGW_API_KEY / BGW_API_SECRET not set");
  return createBitgetQuoteProvider(config.bitget, { timeoutMs: config.bitgetTimeoutMs }).quote({
    inputMint: USDC_MINT, outputMint: input.outputMint, amount: input.amount, feeBps: input.feeBps,
  });
}

/** Unsigned Bitget v0 buy with the same simulation gates as Jupiter. Throws on every refusal; the caller uses Jupiter. */
async function finishBitgetSpotSwap(input: SpotSwapBuild, quoted?: SwapQuote): Promise<{ summary: SpotSwapSummary; transaction: VersionedTransaction }> {
  const config = readSwapQuoteSourceConfig();
  if (!config.bitget) throw new BitgetQuoteError("not_configured", "BGW_API_KEY / BGW_API_SECRET not set");
  const quote = quoted ?? await quoteBitgetSpotSwap({ outputMint: input.token.mint, amount: input.amount, feeBps: input.feeConfig.bps });
  if (!quote.executable || !quote.market) throw new Error("Bitget quote is not executable");
  const slippageFloor = quote.outAmount * BigInt(10_000 - SLIPPAGE_BPS) / 10_000n;
  if (slippageFloor <= 0n) throw new Error("Bitget quote output is too small");
  const minOutAtLeast = input.minOutAtLeast !== undefined && input.minOutAtLeast > slippageFloor ? input.minOutAtLeast : slippageFloor;
  const order = await fetchBitgetOrder({
    wallet: input.walletAddress, inputMint: USDC_MINT, outputMint: input.token.mint, inAmount: input.amount,
    market: quote.market, minOut: minOutAtLeast, feeBps: input.feeConfig.bps, feeWallet: input.feeConfig.wallet.toBase58(),
  }, { credentials: config.bitget, timeoutMs: config.bitgetTimeoutMs });
  const route: BitgetRoute = bitgetOrderRoute(order, {
    wallet: input.walletAddress, inputMint: USDC_MINT, outputMint: input.token.mint, inAmount: input.amount,
    inputAccount: input.usdcAta.toBase58(), outputAccount: input.outputAta.toBase58(), minOutAtLeast,
  });
  const blockers = bitgetRouteBlockers(route, {
    recipient: input.feeConfig.wallet.toBase58(), feeAccount: input.feeAta.toBase58(),
    feeBps: input.feeConfig.bps, feeAmount: input.feeAmount,
  });
  if (blockers.length) throw new BitgetRouteError(blockers[0]!, `Bitget route blocked: ${blockers.join(",")}`);
  // Bitget's own compute-budget instructions (heap frame and the jitodontfront marker) stay. No separate ATA
  // create and no transfer to the fee wallet: the router creates the output account and pays the partner fee.
  const routeInstructions: TransactionInstruction[] = [
    ...route.computeBudgetInstructions.map(ix => instruction(ix, input.wallet)),
    instruction(route.swapInstruction, input.wallet),
  ];
  assertNoDirectFeeWalletInstructions(routeInstructions, input.feeConfig.wallet);
  const { accounts: intermediates } = await rejectUnselectedWalletTokenWrites(
    input.connection, input.wallet, routeInstructions, [input.usdcAta.toBase58(), input.outputAta.toBase58()],
  );
  const readTables = openLookupTableReader(input.connection);
  const tables = await readTables(Object.keys(route.addressesByLookupTableAddress || {}).map(key => new PublicKey(key)));
  validateRouteTables([route], tables);
  const blockhash = (await input.connection.getLatestBlockhash("confirmed")).blockhash;
  const transaction = compileCompactOpenTransaction({ payerKey: input.wallet, recentBlockhash: blockhash, instructions: routeInstructions }, tables).transaction;
  assertOpenTransactionSize(transaction);
  assertWalletOnlySigner(transaction, input.wallet);
  assertBitgetOrderFresh(route);
  const simulated = await simulateWithBalances(input.ctx, transaction, intermediates);
  const checked = verifySpotSwapSimulation({
    amount: input.amount, feeAmount: input.feeAmount, minOut: BigInt(route.otherAmountThreshold),
    maxSolDebit: input.outputRent + SPOT_SWAP_SOL_HEADROOM_LAMPORTS, pre: simulated.pre, post: simulated.post, feeCollection: "partner",
  });
  assertTokenControlUnchanged("USDC", readTokenAccountControl(input.usdcAta, simulated.preRaw[1] ?? null, TOKEN_PROGRAM_ID),
    readTokenAccountControl(input.usdcAta, simInfo(simulated.postAccounts[1]), TOKEN_PROGRAM_ID));
  assertTokenControlUnchanged("Output", readTokenAccountControl(input.outputAta, simulated.preRaw[2] ?? null, input.mint.program),
    readTokenAccountControl(input.outputAta, simInfo(simulated.postAccounts[2]), input.mint.program));
  assertBitgetOrderFresh(route);
  const units = measuredComputeUnitLimit(simulated.unitsConsumed);
  const limitIndex = routeInstructions.findIndex(ix => ix.programId.equals(ComputeBudgetProgram.programId) && ix.data[0] === 2);
  if (limitIndex < 0) throw new Error("Bitget order is missing its compute-unit limit");
  const sized = routeInstructions.map((ix, index) => {
    if (index === limitIndex) return ComputeBudgetProgram.setComputeUnitLimit({ units });
    return capBitgetComputeUnitPrice(ix, units);
  });
  const latest = await input.connection.getLatestBlockhash("confirmed");
  const final = compileCompactOpenTransaction({ payerKey: input.wallet, recentBlockhash: latest.blockhash, instructions: sized }, tables).transaction;
  assertWalletOnlySigner(final, input.wallet);
  const sizeBytes = assertOpenTransactionSize(final);
  const networkFee = await estimateFeeForMessage(input.connection, final.message, "confirmed", {
    fallback: defaultRpcConnection, emptyError: OPEN_FEE_ESTIMATE_MESSAGE,
  });
  const summary: SpotSwapSummary = {
    operation: "spot-swap", wallet: input.walletAddress, inputMint: USDC_MINT,
    outputMint: input.token.mint, outputSymbol: input.token.symbol, outputDecimals: input.mint.decimals,
    outputProgram: input.mint.program.toBase58(), outputAccount: input.outputAta.toBase58(),
    issuerName: input.token.issuerName, outputMintShort: shortAddress(input.token.mint), xstocks: input.token.xstocks,
    amount: input.amount.toString(), feeBps: input.feeConfig.bps, feeAmount: input.feeAmount.toString(),
    feeWalletShort: shortAddress(input.feeConfig.wallet.toBase58()),
    quotedOut: route.outAmount, minOut: route.otherAmountThreshold, priceImpactPct: null,
    simulatedOut: checked.received.toString(),
    solRequirement: input.requirement(BigInt(networkFee), checked.solDebit > 0n ? checked.solDebit : 0n),
    sizeBytes, unitsConsumed: simulated.unitsConsumed, ...stampPreparedBlockhash(latest),
  };
  return { summary, transaction: final };
}

/**
 * Build and simulate a USDC -> stock token swap for `wallet`. `usdcAmount` is in
 * whole USDC (e.g. "2.5"); the fee is taken from it. `allowlist` comes from the
 * token registry (caller); `outputMint` must be on it exactly. `minOutAtLeast`
 * is the minimum output (raw) the user confirmed; a route below it throws
 * `spot_swap_quote_changed` with the new terms.
 *
 * `SWAP_QUOTE_SOURCE=bitget|best` may return a Bitget order when that route is selected and executable.
 * The default, and every Bitget failure, is the Jupiter build.
 */
export async function buildAndSimulateSpotSwap(walletAddress: string, outputMintAddress: string, usdcAmount: string,
  options: { allowlist: SpotSwapAllowlist; connection?: Connection; minOutAtLeast?: bigint }): Promise<{ summary: SpotSwapSummary; transaction: VersionedTransaction }> {
  const connection = options.connection ?? rpcConnection();
  const token = spotSwapTokenFor(options.allowlist, outputMintAddress);
  const wallet = new PublicKey(walletAddress);
  const feeConfig = readSwapFeeConfig();
  if (!feeConfig.wallet || feeConfig.bps <= 0) {
    throw new SpotSwapError("spot_swap_fee_not_configured", "Buying is temporarily unavailable because the platform fee settings are incomplete. Nothing was prepared.");
  }
  const amount = parseTokenAmount(usdcAmount, USDC_DECIMALS);
  const feeAmount = computeSwapFee(amount, feeConfig.bps);
  if (amount <= 0n || feeAmount <= 0n) throw new SpotSwapError("spot_swap_amount_too_small", "Amount is too small to buy");

  const outputMint = new PublicKey(token.mint);
  const usdcMint = new PublicKey(USDC_MINT);
  const usdcAta = getAssociatedTokenAddressSync(usdcMint, wallet, false, TOKEN_PROGRAM_ID);
  const [walletInfo, mintInfo] = await connection.getMultipleAccountsInfo([wallet, outputMint], "confirmed");
  const mint = spotSwapMintIssues(outputMint, mintInfo ?? null);
  if (mint.issues.length) {
    throw new SpotSwapError("spot_swap_token_unavailable", "This token cannot be bought right now", { issues: mint.issues });
  }
  const outputAta = getAssociatedTokenAddressSync(outputMint, wallet, false, mint.program);
  const feeAta = swapFeeRecipientAta(feeConfig.wallet, usdcMint, TOKEN_PROGRAM_ID);
  const ctx: Context = { connection, wallet, outputMint, outputProgram: mint.program, usdcAta, outputAta, feeAta, feeWallet: feeConfig.wallet };
  const [usdcInfo, outputInfo] = await connection.getMultipleAccountsInfo([usdcAta, outputAta], "confirmed");
  const usdcBalance = tokenBalance(usdcAta, usdcInfo ?? null, TOKEN_PROGRAM_ID, wallet, usdcMint, false, "USDC");
  if (usdcBalance < amount) throw new SpotSwapError("spot_swap_insufficient_usdc", "Not enough USDC in this wallet");
  tokenBalance(outputAta, outputInfo ?? null, mint.program, wallet, outputMint, false, "Output");
  const outputAccountExists = Boolean(outputInfo);
  const outputRent = outputAccountExists ? 0n : (await associatedTokenAccountRents(connection, [token.mint]))[0]!.rentLamports;
  const walletLamports = BigInt(walletInfo?.lamports ?? 0);
  // The simulated SOL debit already includes the network fee (the simulation charges the fee payer), so the fee is
  // added only to the deposit, never to the debit. Same fee both times: no compute-unit price, one signature.
  const requirement = (networkFee: bigint, simulatedDebit = 0n): SpotSwapSolRequirement => {
    const floor = outputRent + networkFee;
    const required = simulatedDebit > floor ? simulatedDebit : floor;
    return {
      outputAccountExists, outputAccountRentLamports: outputRent.toString(), networkFeeLamports: networkFee.toString(),
      requiredLamports: required.toString(), walletLamports: walletLamports.toString(), sufficient: walletLamports >= required,
    };
  };
  const early = requirement(BigInt(SPOT_SWAP_BASE_FEE_LAMPORTS));
  if (!early.sufficient) {
    throw new SpotSwapError("spot_swap_insufficient_sol", "Not enough SOL for the token account deposit and network fee", early);
  }

  const buildJupiter = async () => {
  const readTables = openLookupTableReader(connection);
  const built = await withJupiterRouteRetries(async (constraints: JupiterRouteConstraints) => {
    const leg = await feeSwapLeg({
      wallet: walletAddress, inputMint: USDC_MINT, outputMint: token.mint, spend: amount, feeBps: feeConfig.bps,
      native: false, inputFee: true, build: true, constraints, maxPriceImpactBps: JUPITER_LAYER_IMPACT_BPS,
    });
    if (!leg.route || !("swapInstruction" in leg.route)) throw new Error("Spot swap route is missing");
    const route = leg.route as BuildRoute;
    assertSpotSwapPriceImpact(route.priceImpactPct);
    // The fee the route charges is the fee we quote: input mint USDC, floor(amount * bps / 10,000).
    if (!leg.feeInRoute || leg.feeAmount !== feeAmount || BigInt(route.inAmount) !== amount) {
      throw new SpotSwapError("spot_swap_fee_mismatch", "Swap route fee does not match the quoted fee");
    }
    if (!route.swapInstruction.accounts.some((key) => key.pubkey === feeAta.toBase58() && key.isWritable)) {
      throw new SpotSwapError("spot_swap_fee_mismatch", "Jupiter swap does not pay the protocol fee account");
    }
    const routeInstructions = swapRouteInstructions([route], wallet);
    const { accounts: intermediates } = await rejectUnselectedWalletTokenWrites(connection, wallet, routeInstructions, [usdcAta.toBase58(), outputAta.toBase58()]);
    const tables = await readTables(Object.keys(route.addressesByLookupTableAddress || {}).map((key) => new PublicKey(key)));
    validateRouteTables([route], tables);
    const instructions = await compactAtaInstructions(connection, [
      atomicComputeUnitLimitInstruction(),
      createAssociatedTokenAccountIdempotentInstruction(wallet, outputAta, wallet, outputMint, mint.program),
      ...routeInstructions,
    ]);
    assertNoDirectFeeWalletInstructions(instructions, feeConfig.wallet);
    if (instructions.some((ix) => ix.keys.some((key) => key.pubkey.equals(feeConfig.wallet!)))) {
      throw new SpotSwapError("spot_swap_fee_mismatch", "Spot swap must not reference the fee wallet directly");
    }
    const blockhash = (await connection.getLatestBlockhash("confirmed")).blockhash;
    const transaction = compileCompactOpenTransaction({ payerKey: wallet, recentBlockhash: blockhash, instructions }, tables).transaction;
    assertOpenTransactionSize(transaction);
    return { leg, route, instructions, intermediates, tables, transaction };
  });
  assertWalletOnlySigner(built.transaction, wallet);
  // Bind to what the user confirmed: the route's on-chain minimum (Jupiter otherAmountThreshold) must not be below the
  // minimum shown with the quote. A lower one is returned as new terms for the user to confirm, never signed silently.
  if (options.minOutAtLeast !== undefined && built.leg.minOut < options.minOutAtLeast) {
    // The new terms carry the same buffer as a quote, so confirming them is not undone by the next small move.
    const terms: SpotSwapChangedTerms = {
      quotedOut: built.route.outAmount, minOut: spotSwapConfirmMinOut(BigInt(built.route.outAmount), built.leg.minOut).toString(),
      priceImpactPct: built.route.priceImpactPct ?? null,
    };
    throw new SpotSwapError("spot_swap_quote_changed",
      "The price moved since your quote, so nothing was prepared. Check the new amount and press Buy again.", terms);
  }

  const simulated = await simulateWithBalances(ctx, built.transaction, built.intermediates);
  const checked = verifySpotSwapSimulation({
    amount, feeAmount, minOut: built.leg.minOut, maxSolDebit: outputRent + SPOT_SWAP_SOL_HEADROOM_LAMPORTS,
    pre: simulated.pre, post: simulated.post,
  });

  // Simulated with the 1.4M ceiling; ship the measured limit (same position, same keys).
  const limitIndex = built.instructions.findIndex((ix) => ix.programId.equals(ComputeBudgetProgram.programId) && ix.data[0] === 2);
  if (limitIndex < 0) throw new Error("Spot swap is missing its compute-unit limit");
  const sized = built.instructions.map((ix, index) => index === limitIndex
    ? ComputeBudgetProgram.setComputeUnitLimit({ units: measuredComputeUnitLimit(simulated.unitsConsumed) }) : ix);
  // One compact compile with the latest blockhash. Re-stamping with every route table would undo the compaction and can
  // push a transaction that fit back over 1,232 bytes, after the route retries are already over.
  const latest = await connection.getLatestBlockhash("confirmed");
  const final = compileCompactOpenTransaction({ payerKey: wallet, recentBlockhash: latest.blockhash, instructions: sized }, built.tables).transaction;
  assertWalletOnlySigner(final, wallet);
  const sizeBytes = assertOpenTransactionSize(final);
  const networkFee = await estimateFeeForMessage(connection, final.message, "confirmed", {
    fallback: defaultRpcConnection, emptyError: OPEN_FEE_ESTIMATE_MESSAGE,
  });
  const solRequirement = requirement(BigInt(networkFee), checked.solDebit > 0n ? checked.solDebit : 0n);

  const summary: SpotSwapSummary = {
    operation: "spot-swap", wallet: walletAddress, inputMint: USDC_MINT,
    outputMint: token.mint, outputSymbol: token.symbol, outputDecimals: mint.decimals, outputProgram: mint.program.toBase58(),
    outputAccount: outputAta.toBase58(), issuerName: token.issuerName, outputMintShort: shortAddress(token.mint), xstocks: token.xstocks,
    amount: amount.toString(), feeBps: feeConfig.bps, feeAmount: feeAmount.toString(),
    feeWalletShort: shortAddress(feeConfig.wallet!.toBase58()),
    quotedOut: built.route.outAmount, minOut: built.leg.minOut.toString(), priceImpactPct: built.route.priceImpactPct ?? null,
    simulatedOut: checked.received.toString(), solRequirement, sizeBytes, unitsConsumed: simulated.unitsConsumed,
    ...stampPreparedBlockhash(latest),
  };
  return { summary, transaction: final };
  };

  const source = readSwapQuoteSourceConfig().source;
  if (source === "jupiter") return buildJupiter();
  const prepared: SpotSwapBuild = {
    connection, walletAddress, wallet, token, feeConfig: { wallet: feeConfig.wallet, bps: feeConfig.bps },
    amount, feeAmount, outputMint, usdcAta, outputAta, feeAta, mint, ctx, outputRent, requirement,
    minOutAtLeast: options.minOutAtLeast,
  };
  const config = readSwapQuoteSourceConfig();
  const blockers = bitgetExecutionBlockers();
  if (!config.bitget || blockers.length) {
    logBitgetBuild(source, "jupiter", !config.bitget ? "not_configured" : blockers.join(","));
    return buildJupiter();
  }
  if (source === "best") {
    // Attach the rejection handler before any await. A Jupiter failure while the Bitget quote is in flight
    // must not become an unhandled rejection.
    const jupiterSettled = settle(buildJupiter());
    let bitgetQuote: SwapQuote;
    try {
      bitgetQuote = await quoteBitgetSpotSwap({ outputMint: token.mint, amount, feeBps: feeConfig.bps });
    } catch (error) {
      const jupiter = await jupiterSettled;
      if (!jupiter.ok) throw jupiter.reason;
      logBitgetBuild(source, "jupiter", bitgetBuildFailure(error));
      return jupiter.value;
    }
    const jupiter = await jupiterSettled;
    const bitgetExecutable = Boolean(bitgetQuote.executable && bitgetQuote.market);
    const bitgetBetter = bitgetExecutable && (!jupiter.ok || bitgetQuote.outAmount > BigInt(jupiter.value.summary.quotedOut));
    if (bitgetBetter) {
      try {
        const bitget = await finishBitgetSpotSwap(prepared, bitgetQuote);
        logBitgetBuild(source, "bitget");
        return bitget;
      } catch (error) {
        if (!jupiter.ok) throw jupiter.reason;
        logBitgetBuild(source, "jupiter", bitgetBuildFailure(error));
        return jupiter.value;
      }
    }
    if (!jupiter.ok) throw jupiter.reason;
    logBitgetBuild(source, "jupiter");
    return jupiter.value;
  }
  try {
    const bitget = await finishBitgetSpotSwap(prepared);
    logBitgetBuild(source, "bitget");
    return bitget;
  } catch (error) {
    logBitgetBuild(source, "jupiter", bitgetBuildFailure(error));
    return buildJupiter();
  }
}

export type SpotSwapQuote = {
  outputMint: string; outputMintShort: string; outputSymbol: string; issuerName: string; xstocks: boolean;
  amount: string; feeBps: number; feeAmount: string; feeWalletShort: string;
  /** `minOut`: the minimum shown and confirmed, SPOT_SWAP_CONFIRM_SLIPPAGE_BPS below `quotedOut` (see spotSwapConfirmMinOut). */
  quotedOut: string; minOut: string; priceImpactPct: string | null;
  /** Refundable deposit if the wallet has no account for this token yet. */
  newAccountRentLamports: string; baseNetworkFeeLamports: number;
};

/** Read-only price preview before a wallet is connected: fee, quoted and minimum
 * output, and the SOL the UI should warn about. Builds no transaction. */
export async function quoteSpotSwap(outputMintAddress: string, usdcAmount: string,
  options: { allowlist: SpotSwapAllowlist; connection?: Connection }): Promise<SpotSwapQuote> {
  const connection = options.connection ?? rpcConnection();
  const token = spotSwapTokenFor(options.allowlist, outputMintAddress);
  const feeConfig = readSwapFeeConfig();
  if (!feeConfig.wallet || feeConfig.bps <= 0) {
    throw new SpotSwapError("spot_swap_fee_not_configured", "Buying is temporarily unavailable because the platform fee settings are incomplete.");
  }
  const amount = parseTokenAmount(usdcAmount, USDC_DECIMALS);
  const feeAmount = computeSwapFee(amount, feeConfig.bps);
  if (amount <= 0n || feeAmount <= 0n) throw new SpotSwapError("spot_swap_amount_too_small", "Amount is too small to buy");
  const [mintInfo] = await connection.getMultipleAccountsInfo([new PublicKey(token.mint)], "confirmed");
  const mint = spotSwapMintIssues(new PublicKey(token.mint), mintInfo ?? null);
  if (mint.issues.length) throw new SpotSwapError("spot_swap_token_unavailable", "This token cannot be bought right now", { issues: mint.issues });
  const legPromise = feeSwapLeg({
    wallet: "", inputMint: USDC_MINT, outputMint: token.mint, spend: amount, feeBps: feeConfig.bps, inputFee: true, build: false,
    constraints: { maxAccounts: JUPITER_MAX_ACCOUNTS.wide }, maxPriceImpactBps: JUPITER_LAYER_IMPACT_BPS,
  });
  // SWAP_QUOTE_SOURCE=bitget|best only: log a Bitget comparison next to this Jupiter quote. The price returned
  // here stays Jupiter's (the minimum Buy confirms). buildAndSimulateSpotSwap executes Bitget when it is selected
  // and executable, and falls back to Jupiter on any Bitget error. No-op by default.
  void compareSwapQuoteInBackground({
    request: { inputMint: USDC_MINT, outputMint: token.mint, amount, feeBps: feeConfig.bps },
    jupiterRoute: legPromise.then(leg => leg.route, () => null), context: "spot-swap-quote",
  });
  const leg = await legPromise;
  if (!leg.route || leg.feeAmount !== feeAmount) throw new SpotSwapError("spot_swap_fee_mismatch", "Swap quote fee does not match the protocol fee");
  assertSpotSwapPriceImpact(leg.route.priceImpactPct);
  const rent = (await associatedTokenAccountRents(connection, [token.mint]))[0]!.rentLamports;
  return {
    outputMint: token.mint, outputMintShort: shortAddress(token.mint), outputSymbol: token.symbol, issuerName: token.issuerName, xstocks: token.xstocks,
    amount: amount.toString(), feeBps: feeConfig.bps, feeAmount: feeAmount.toString(), feeWalletShort: shortAddress(feeConfig.wallet.toBase58()),
    quotedOut: leg.route.outAmount, minOut: spotSwapConfirmMinOut(BigInt(leg.route.outAmount), leg.minOut).toString(), priceImpactPct: leg.route.priceImpactPct ?? null,
    newAccountRentLamports: rent.toString(), baseNetworkFeeLamports: SPOT_SWAP_BASE_FEE_LAMPORTS,
  };
}
