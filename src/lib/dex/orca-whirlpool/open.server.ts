import "@/lib/engine-host";
import "server-only";

import { createAssociatedTokenAccountIdempotentInstruction, getAssociatedTokenAddressSync, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID, unpackAccount } from "@solana/spl-token";
import { PublicKey, type AccountInfo, type Connection, type TransactionInstruction } from "@solana/web3.js";
import { decodeWhirlpool, orcaTickArrayAddress, orcaTickArrayStartIndex, type WhirlpoolState } from "@sofinance/engine/protocols/orca/accounts";
import { ORCA_ALLOWLISTED_POOLS, ORCA_WHIRLPOOL_PROGRAM_ID, ORCA_WHIRLPOOLS_CONFIG, type OrcaAllowlistedPool } from "@sofinance/engine/protocols/orca/constants";
import {
  orcaClosePositionWithTokenExtensionsInstruction, orcaIncreaseLiquidityV2Instruction, orcaOpenPositionWithTokenExtensionsInstruction, orcaPositionPda,
  orcaPositionTokenAccount, type OrcaModifyLiquidityAccounts,
} from "@sofinance/engine/protocols/orca/instructions";
import { orcaAmountsForLiquidityRoundUp, orcaLiquidityForAmounts } from "@sofinance/engine/protocols/orca/liquidity";
import { decodeOrcaPosition, isOrcaPositionAccount, ORCA_MAX_TICK, ORCA_MIN_TICK, orcaAmountsForLiquidity, orcaRangeSide, type OrcaPosition } from "@sofinance/engine/protocols/orca/position";
import { MIN_SOL_LAMPORTS, SLIPPAGE_BPS } from "@sofinance/engine/ids";
import type { SwapFeeConfig } from "@sofinance/engine/swap/fee";
import { swapRouteInstructions } from "@sofinance/engine/swap/instructions";
import { JUPITER_ROUTE_ATTEMPTS, isTxOversizeError } from "@sofinance/engine/jupiter-route-retry";
import { mergeExcludeDexes, withSwapLegSimulationRetry } from "../swap-sim-retry";
import { assertOpenTransactionSize, compactAtaInstructions, compileCompactOpenTransaction, openLookupTableReader } from "@sofinance/engine/open-transaction";
import { ATOMIC_COMPUTE_UNIT_LIMIT, measuredComputeUnitLimit } from "@sofinance/engine/transaction-limits";
import { padAmountMax, toleranceLiquidity } from "@sofinance/engine/quote-math";
import { scaledUiMultiplierFromMint } from "@sofinance/engine/scaled-ui-multiplier";
import { dedupePresetsByWidth } from "@/lib/meteora-range-apr";
import { resolvePresetRanges } from "@/lib/range-apr/preset-ranges";
import type { DexFeeStrategy, OpenRangePreset, OpenRequest } from "../adapter";
import { DexError } from "../errors";
import { assertFeeWalletConfigured } from "../fee-wallet.server";
import { openSolNeed, type OpenSolParts } from "../sol-need";
import { SOLANA_DEPOSIT_EXTRA_INPUTS } from "../deposit-inputs";
import { assertDepositInputBalance, assertSimulatedInputSpend, isNativeSolInput, nativeSolDepositInstructions, nativeSolSpend } from "../native-sol-input";
import {
  OPEN_NETWORK_FEE_LAMPORTS, SIGNATURE_LAMPORTS, accountData, assertPoolMintUsable, assertSwapOnlyFeeRule, compileV0, cuLimit, depositIntermediateRentAllowance,
  depositSwapLegs, encode, missingTokenAccountRents, publicKey, simulate, sol, sumRent, tokenAccount, type BuiltStep, type DepositSide, type NewTokenAccount,
} from "../solana-step.server";
import { feeRuleBps } from "../types";
import { orcaWhirlpoolDescriptor } from "./descriptor";

/**
 * Orca Whirlpool open, behind the shared DEX contract. Two wallet steps plus a recovery (the Meteora shape):
 *   1/2 setup    the wallet's own pool-token ATAs + `open_position_with_token_extensions` (a fresh browser-held
 *                keypair cosigns as the position NFT mint; Token-2022 NFT, no metadata). The wallet pays the rent of the
 *                position account, the NFT mint and the NFT token account, all three refunded by
 *                `close_position_with_token_extensions`. No swap, no fee.
 *   2/2 deposit  Jupiter legs for the part of the input that is not already a pool token (fee = Jupiter
 *                `platformFeeBps` in the input mint, into the fee wallet's pre-existing ATA), then
 *                `increase_liquidity_v2` sized from the legs' minimum outputs (less the slippage tolerance).
 *   recovery     `close_position_with_token_extensions` on an empty position: rent back to the owner.
 * Before anything is built: the pool must be on the curated allowlist and match chain (config, mints), both mints pass
 * `assertPoolMintUsable` (no active transfer hook / pause / transfer fee), the range sits on the pool's tick spacing
 * inside the legal bounds, and BOTH tick arrays it needs already exist (a new one costs ~0.07 SOL nobody gets back, so
 * SoFinance never creates one). Every transaction runs `assertSwapOnlyFeeRule`. Nothing here signs or sends.
 */

export type OrcaOpenDeps = {
  connection: Connection;
  fees: DexFeeStrategy;
  feeConfig: () => SwapFeeConfig;
};

export type OrcaPoolState = {
  poolId: string;
  whirlpool: WhirlpoolState;
  tokenProgramA: string;
  tokenProgramB: string;
  decimalsA: number;
  decimalsB: number;
  multiplierA?: number;
  multiplierB?: number;
  slot: number;
};

export type OrcaSide = "a" | "b";

export type OrcaOpenPlan = {
  pool: OrcaPoolState;
  tickLower: number;
  tickUpper: number;
  tickArrayLower: PublicKey;
  tickArrayUpper: PublicKey;
  amount: bigint;
  inputMint: string;
  inputProgram: string;
  sides: DepositSide<OrcaSide>[];
  legBps: number;
  platformFeeRaw: bigint;
};

/**
 * Data sizes of the accounts `open_position_with_token_extensions` creates without token metadata: Position (216),
 * the Token-2022 NFT mint with MintCloseAuthority (165 + 1 + 36 = 202) and its Token-2022 ATA with ImmutableOwner
 * (165 + 1 + 4 = 170). All three are closed (rent back) by `close_position_with_token_extensions`.
 */
export const ORCA_POSITION_ACCOUNT_SIZES = Object.freeze({ position: 216, mint: 202, tokenAccount: 170 });

const listedPool = (poolId: string): OrcaAllowlistedPool | null => ORCA_ALLOWLISTED_POOLS.find((pool) => pool.poolAddress === poolId) ?? null;

function tokenProgramOf(info: AccountInfo<Buffer> | null, mint: string): string {
  if (!info) throw new DexError("UPSTREAM", `This pool's token ${mint} was not found on chain.`);
  return info.owner.toBase58();
}

/** Pool (allowlisted + on-chain Whirlpool) and both mints. `requireListed: false` for withdraw / claim (never trap funds). */
export async function readOrcaPool(deps: Pick<OrcaOpenDeps, "connection">, poolId: string, options: { requireListed: boolean } = { requireListed: true }): Promise<OrcaPoolState> {
  const poolKey = publicKey(poolId, "pool id");
  const listed = listedPool(poolKey.toBase58());
  if (options.requireListed && !listed) throw new DexError("UNSUPPORTED", "This Orca pool is not on SoFinance's pool list, so it can't be opened here.");
  const { context, value: [info] } = await deps.connection.getMultipleAccountsInfoAndContext([poolKey], "confirmed");
  if (!info || info.owner.toBase58() !== ORCA_WHIRLPOOL_PROGRAM_ID) throw new DexError("UPSTREAM", "This Orca pool account was not found on chain.");
  const whirlpool = decodeWhirlpool(info.data);
  if (listed && (whirlpool.whirlpoolsConfig !== ORCA_WHIRLPOOLS_CONFIG || whirlpool.tokenMintA !== listed.mintA || whirlpool.tokenMintB !== listed.mintB)) {
    throw new DexError("UPSTREAM", "This Orca pool on chain no longer matches SoFinance's pool list, so nothing was built.");
  }
  const [mintAInfo, mintBInfo] = await deps.connection.getMultipleAccountsInfo([new PublicKey(whirlpool.tokenMintA), new PublicKey(whirlpool.tokenMintB)], "confirmed");
  const tokenProgramA = tokenProgramOf(mintAInfo ?? null, whirlpool.tokenMintA);
  const tokenProgramB = tokenProgramOf(mintBInfo ?? null, whirlpool.tokenMintB);
  const mintA = assertPoolMintUsable(whirlpool.tokenMintA, mintAInfo ?? null, tokenProgramA, "Orca pool");
  const mintB = assertPoolMintUsable(whirlpool.tokenMintB, mintBInfo ?? null, tokenProgramB, "Orca pool");
  const multiplierA = scaledUiMultiplierFromMint(mintA);
  const multiplierB = scaledUiMultiplierFromMint(mintB);
  return {
    poolId: poolKey.toBase58(), whirlpool, tokenProgramA, tokenProgramB, decimalsA: mintA.decimals, decimalsB: mintB.decimals, slot: context.slot,
    ...(multiplierA !== undefined ? { multiplierA } : {}), ...(multiplierB !== undefined ? { multiplierB } : {}),
  };
}

/** Lowest / highest initializable tick on this pool's spacing. */
export function orcaTickBounds(tickSpacing: number) {
  return { min: Math.ceil(ORCA_MIN_TICK / tickSpacing) * tickSpacing, max: Math.floor(ORCA_MAX_TICK / tickSpacing) * tickSpacing };
}

/** The shared presets on this pool's tick grid (the same resolver the range-APR estimate prices). `units` = tick-spacing steps. */
export function orcaOpenPresets(pool: OrcaPoolState): OpenRangePreset[] {
  const { tickCurrentIndex, sqrtPriceX64, tickSpacing } = pool.whirlpool;
  return dedupePresetsByWidth(resolvePresetRanges({
    tickCurrent: tickCurrentIndex, sqrtPriceX64: sqrtPriceX64.toString(), decimalsA: pool.decimalsA, decimalsB: pool.decimalsB, tickSpacing,
  })).map((preset) => ({
    id: preset.id, lowerUnit: preset.tickLower, upperUnit: preset.tickUpper, units: (preset.tickUpper - preset.tickLower) / tickSpacing,
    priceLower: preset.priceLower, priceUpper: preset.priceUpper,
  }));
}

/** Tick range of a request: a shared preset, or raw ticks on the pool's spacing. */
export function orcaRequestRange(request: Pick<OpenRequest, "range">, pool: OrcaPoolState): { tickLower: number; tickUpper: number } {
  const { range } = request;
  const { tickSpacing } = pool.whirlpool;
  if (range.kind === "preset") {
    const preset = orcaOpenPresets(pool).find((item) => item.id === range.presetId);
    if (!preset) throw new DexError("RANGE_UNSUPPORTED", `The "${range.presetId}" range is not offered for this pool.`);
    return { tickLower: preset.lowerUnit, tickUpper: preset.upperUnit };
  }
  const bounds = orcaTickBounds(tickSpacing);
  if (!Number.isInteger(range.lower) || !Number.isInteger(range.upper) || range.upper <= range.lower) {
    throw new DexError("INVALID_REQUEST", "The range must be whole ticks with the upper tick above the lower tick.");
  }
  if (range.lower % tickSpacing !== 0 || range.upper % tickSpacing !== 0) {
    throw new DexError("INVALID_REQUEST", `Both range ticks must be multiples of this pool's tick spacing (${tickSpacing}).`);
  }
  if (range.lower < bounds.min || range.upper > bounds.max) throw new DexError("INVALID_REQUEST", "The range is outside the ticks Orca allows.");
  return { tickLower: range.lower, tickUpper: range.upper };
}

/** Both tick arrays the range touches must already exist: SoFinance never pays for a new shared Orca account. */
export async function checkOrcaTickArrays(connection: Connection, pool: OrcaPoolState, tickLower: number, tickUpper: number) {
  const { tickSpacing } = pool.whirlpool;
  const lower = new PublicKey(orcaTickArrayAddress(pool.poolId, orcaTickArrayStartIndex(tickLower, tickSpacing)));
  const upper = new PublicKey(orcaTickArrayAddress(pool.poolId, orcaTickArrayStartIndex(tickUpper, tickSpacing)));
  const infos = await connection.getMultipleAccountsInfo(lower.equals(upper) ? [lower] : [lower, upper], "confirmed");
  if (infos.some((info) => !info || info.owner.toBase58() !== ORCA_WHIRLPOOL_PROGRAM_ID)) {
    throw new DexError("NEEDS_NEW_SHARED_ACCOUNT", "This range needs a shared Orca account (a tick array) that doesn't exist yet. Creating it costs SOL you would not get back, so SoFinance doesn't open it. Pick a range closer to the current price.");
  }
  return { tickArrayLower: lower, tickArrayUpper: upper };
}

function inputProgramFor(pool: OrcaPoolState, inputMint: string) {
  if (inputMint === pool.whirlpool.tokenMintA) return pool.tokenProgramA;
  if (inputMint === pool.whirlpool.tokenMintB) return pool.tokenProgramB;
  return TOKEN_PROGRAM_ID.toBase58(); // USDC
}

export function assertOrcaDepositInput(input: OpenRequest["input"], pool: OrcaPoolState, slippageBps: number) {
  const { token } = input;
  if (![pool.whirlpool.tokenMintA, pool.whirlpool.tokenMintB, ...SOLANA_DEPOSIT_EXTRA_INPUTS.map((item) => item.id)].includes(token)) {
    throw new DexError("INPUT_TOKEN_UNSUPPORTED", "This token can't be used for this Orca position. Use SOL, USDC, USDT or one of the pool's two tokens.");
  }
  if (!/^\d+$/.test(input.amountRaw) || BigInt(input.amountRaw) <= 0n) {
    throw new DexError("INVALID_REQUEST", "The deposit amount must be a whole number of the token's smallest units, above zero.");
  }
  if (slippageBps !== SLIPPAGE_BPS) {
    throw new DexError("INVALID_REQUEST", `Orca deposits use a fixed ${SLIPPAGE_BPS / 100}% slippage limit; send slippageBps ${SLIPPAGE_BPS}.`);
  }
}

/**
 * Splits `amount` over the two sides by value at the pool price: the token A the range needs per unit of liquidity,
 * valued in B at sqrtPrice², against the token B it needs. Out of range, everything goes to the one side it holds.
 */
export function orcaDepositSplit(amount: bigint, pool: OrcaPoolState, tickLower: number, tickUpper: number): { a: bigint; b: bigint } {
  const { sqrtPriceX64 } = pool.whirlpool;
  const unit = orcaAmountsForLiquidityRoundUp(1n << 64n, sqrtPriceX64, tickLower, tickUpper);
  const valueA = (unit.amountA * sqrtPriceX64 * sqrtPriceX64) >> 128n;
  const total = valueA + unit.amountB;
  if (total === 0n) throw new DexError("RANGE_UNSUPPORTED", "This range is too narrow to hold any liquidity. Pick a wider range.");
  const a = (amount * valueA) / total;
  return { a, b: amount - a };
}

/** Everything quote and both steps (and add) share; throws a DexError when the deposit cannot proceed. */
export async function planOrcaDeposit(
  deps: OrcaOpenDeps, request: Pick<OpenRequest, "owner" | "input" | "slippageBps">, pool: OrcaPoolState, range: { tickLower: number; tickUpper: number },
  op: "open" | "add" = "open",
): Promise<OrcaOpenPlan> {
  publicKey(request.owner, "wallet");
  assertOrcaDepositInput(request.input, pool, request.slippageBps);
  const arrays = await checkOrcaTickArrays(deps.connection, pool, range.tickLower, range.tickUpper);
  const amount = BigInt(request.input.amountRaw);
  const split = orcaDepositSplit(amount, pool, range.tickLower, range.tickUpper);
  const sides = ([
    { side: "a", mint: pool.whirlpool.tokenMintA, spend: split.a },
    { side: "b", mint: pool.whirlpool.tokenMintB, spend: split.b },
  ] as const).filter((item) => item.spend > 0n).map((item) => ({ ...item, swapped: item.mint !== request.input.token }));
  // The rate comes from the fee policy only; a charging policy without a fee wallet throws MISCONFIGURED.
  const legBps = feeRuleBps(deps.fees.policy[op]);
  assertFeeWalletConfigured({ dexId: orcaWhirlpoolDescriptor.id, op, charges: legBps > 0, feeWallet: deps.feeConfig().wallet?.toBase58() ?? null });
  const platformFeeRaw = legBps ? sides.filter((s) => s.swapped).reduce((sum, s) => sum + deps.fees.feeFor(op, s.spend), 0n) : 0n;
  return {
    pool, ...range, ...arrays, amount, inputMint: request.input.token, inputProgram: inputProgramFor(pool, request.input.token), sides, legBps, platformFeeRaw,
  };
}

/** Rent of the three accounts the open creates (all refunded on close) at the live rate. */
/**
 * What the Whirlpool program actually funds the 216-byte Position PDA with, observed on mainnet 2026-11-30 (simulated
 * opens and existing positions both hold exactly this). It is above `getMinimumBalanceForRentExemption(216)` since the
 * rent-rate change, so the RPC minimum alone under-quotes. The setup simulation still checks the real SOL debit.
 */
export const ORCA_POSITION_ACCOUNT_LAMPORTS = 3_953_280n;

export async function orcaPositionRent(connection: Connection): Promise<bigint> {
  const { position, mint, tokenAccount } = ORCA_POSITION_ACCOUNT_SIZES;
  const rentOf = async (size: number) => BigInt(await connection.getMinimumBalanceForRentExemption(size, "confirmed"));
  const [positionMin, mintRent, accountRent] = await Promise.all([rentOf(position), rentOf(mint), rentOf(tokenAccount)]);
  const positionRent = positionMin > ORCA_POSITION_ACCOUNT_LAMPORTS ? positionMin : ORCA_POSITION_ACCOUNT_LAMPORTS;
  return positionRent + mintRent + accountRent;
}

export type OrcaOpenRent = { positionLamports: bigint; tokenAccounts: NewTokenAccount[]; tokenAccountLamports: bigint; totalLamports: bigint };

export function poolTokenAccounts(pool: OrcaPoolState, owner: PublicKey) {
  return {
    ataA: getAssociatedTokenAddressSync(new PublicKey(pool.whirlpool.tokenMintA), owner, true, new PublicKey(pool.tokenProgramA)),
    ataB: getAssociatedTokenAddressSync(new PublicKey(pool.whirlpool.tokenMintB), owner, true, new PublicKey(pool.tokenProgramB)),
  };
}

export async function missingOrcaPoolTokenAccounts(connection: Connection, pool: OrcaPoolState, exists: { ataAExists: boolean; ataBExists: boolean }) {
  return missingTokenAccountRents(connection, [...(exists.ataAExists ? [] : [pool.whirlpool.tokenMintA]), ...(exists.ataBExists ? [] : [pool.whirlpool.tokenMintB])]);
}

export async function orcaOpenRent(connection: Connection, pool: OrcaPoolState, exists: { ataAExists: boolean; ataBExists: boolean }): Promise<OrcaOpenRent> {
  const [positionLamports, tokenAccounts] = await Promise.all([orcaPositionRent(connection), missingOrcaPoolTokenAccounts(connection, pool, exists)]);
  const tokenAccountLamports = sumRent(tokenAccounts);
  return { positionLamports, tokenAccounts, tokenAccountLamports, totalLamports: positionLamports + tokenAccountLamports };
}

/** Whether `owner` already holds the pool's two token accounts (the quote has no position key yet). */
export async function ownerOrcaTokenAccountsExist(connection: Connection, pool: OrcaPoolState, owner: string) {
  const wallet = publicKey(owner, "wallet");
  const { ataA, ataB } = poolTokenAccounts(pool, wallet);
  const [a, b] = await connection.getMultipleAccountsInfo([ataA, ataB], "confirmed");
  return {
    ataAExists: tokenAccount(a ?? null, ataA, wallet, pool.whirlpool.tokenMintA, pool.tokenProgramA).exists,
    ataBExists: tokenAccount(b ?? null, ataB, wallet, pool.whirlpool.tokenMintB, pool.tokenProgramB).exists,
  };
}

/** The SOL parts of an open; the setup check and the quote both use this. */
export const orcaOpenSolParts = (rentLamports: bigint, swapAccountsLamports: bigint): OpenSolParts => ({
  rentLamports, networkFeeLamports: OPEN_NETWORK_FEE_LAMPORTS, swapAccountsLamports, reserveLamports: BigInt(MIN_SOL_LAMPORTS),
});

export type OrcaWalletState = {
  walletLamports: bigint;
  ataA: PublicKey; ataB: PublicKey; inputAta: PublicKey;
  ataAExists: boolean; ataBExists: boolean;
  inputBalance: bigint;
  positionInfo: AccountInfo<Buffer> | null;
  slot: number;
};

export async function readOrcaWallet(connection: Connection, plan: OrcaOpenPlan, owner: string, positionMint: string): Promise<OrcaWalletState> {
  const wallet = new PublicKey(owner);
  const { whirlpool } = plan.pool;
  const { ataA, ataB } = poolTokenAccounts(plan.pool, wallet);
  const inputAta = getAssociatedTokenAddressSync(new PublicKey(plan.inputMint), wallet, true, new PublicKey(plan.inputProgram));
  const position = orcaPositionPda(new PublicKey(positionMint));
  const { context, value } = await connection.getMultipleAccountsInfoAndContext([wallet, ataA, ataB, inputAta, position], "confirmed");
  const [walletInfo, ataAInfo, ataBInfo, inputInfo, positionInfo] = value;
  const a = tokenAccount(ataAInfo ?? null, ataA, wallet, whirlpool.tokenMintA, plan.pool.tokenProgramA);
  const b = tokenAccount(ataBInfo ?? null, ataB, wallet, whirlpool.tokenMintB, plan.pool.tokenProgramB);
  const input = tokenAccount(inputInfo ?? null, inputAta, wallet, plan.inputMint, plan.inputProgram);
  return {
    walletLamports: BigInt(walletInfo?.lamports ?? 0), ataA, ataB, inputAta, ataAExists: a.exists, ataBExists: b.exists,
    inputBalance: input.amount, positionInfo: positionInfo ?? null, slot: context.slot,
  };
}

/** The input covers the amount: the token account, or for native SOL the wallet's SOL (plus `solNeedLamports`). */
export function assertInputBalance(plan: Pick<OrcaOpenPlan, "amount" | "inputMint">, state: Pick<OrcaWalletState, "inputBalance" | "walletLamports">, solNeedLamports = 0n) {
  assertDepositInputBalance({ inputMint: plan.inputMint, amount: plan.amount, tokenBalance: state.inputBalance, walletLamports: state.walletLamports, solNeedLamports });
}

/** After simulation: the SOL debit cap (plus the deposit itself for native SOL) and the input-account spend. */
export function assertSimulatedDeposit(plan: Pick<OrcaOpenPlan, "amount" | "inputMint" | "inputProgram">, state: Pick<OrcaWalletState, "inputAta" | "inputBalance" | "walletLamports">,
  sim: { accounts?: ({ lamports: number; data: string[] } | null)[] | null }, allowance: bigint, what: string) {
  const solDebit = state.walletLamports - BigInt(sim.accounts?.[1]?.lamports ?? 0);
  if (solDebit > allowance + nativeSolSpend(plan.inputMint, plan.amount)) throw new DexError("UPSTREAM", `The ${what} simulation spends more SOL than allowed, so nothing was sent.`);
  const inputAfter = accountData(sim.accounts?.[2]);
  const inputProgram = new PublicKey(plan.inputProgram);
  const remaining = inputAfter ? unpackAccount(state.inputAta, { data: inputAfter, owner: inputProgram, lamports: 0, executable: false }, inputProgram).amount : 0n;
  assertSimulatedInputSpend({ inputMint: plan.inputMint, amount: plan.amount, before: state.inputBalance, after: remaining, what });
}

function setupInstructions(plan: OrcaOpenPlan, state: OrcaWalletState, owner: string, positionMint: string, units = ATOMIC_COMPUTE_UNIT_LIMIT): TransactionInstruction[] {
  const wallet = new PublicKey(owner);
  const { whirlpool, tokenProgramA, tokenProgramB } = plan.pool;
  return [
    cuLimit(units),
    ...(state.ataAExists ? [] : [createAssociatedTokenAccountIdempotentInstruction(wallet, state.ataA, wallet, new PublicKey(whirlpool.tokenMintA), new PublicKey(tokenProgramA))]),
    ...(state.ataBExists ? [] : [createAssociatedTokenAccountIdempotentInstruction(wallet, state.ataB, wallet, new PublicKey(whirlpool.tokenMintB), new PublicKey(tokenProgramB))]),
    orcaOpenPositionWithTokenExtensionsInstruction({
      funder: wallet, owner: wallet, positionMint: new PublicKey(positionMint), whirlpool: new PublicKey(plan.pool.poolId),
      tickLowerIndex: plan.tickLower, tickUpperIndex: plan.tickUpper,
    }),
  ];
}

/** The NFT account of a position and the program that owns its mint (Token-2022 for new opens; SPL for older positions). */
export function orcaModifyAccounts(pool: OrcaPoolState, owner: PublicKey, positionMint: PublicKey, positionTokenAccount: PublicKey,
  arrays: { tickArrayLower: PublicKey; tickArrayUpper: PublicKey }, atas: { ataA: PublicKey; ataB: PublicKey }): OrcaModifyLiquidityAccounts {
  const { whirlpool } = pool;
  return {
    whirlpool: new PublicKey(pool.poolId), tokenProgramA: new PublicKey(pool.tokenProgramA), tokenProgramB: new PublicKey(pool.tokenProgramB),
    positionAuthority: owner, position: orcaPositionPda(positionMint), positionTokenAccount,
    tokenMintA: new PublicKey(whirlpool.tokenMintA), tokenMintB: new PublicKey(whirlpool.tokenMintB),
    tokenOwnerAccountA: atas.ataA, tokenOwnerAccountB: atas.ataB,
    tokenVaultA: new PublicKey(whirlpool.tokenVaultA), tokenVaultB: new PublicKey(whirlpool.tokenVaultB),
    ...arrays,
  };
}

/**
 * increase_liquidity_v2 sized from what the legs guarantee: the most liquidity both amounts buy, less the slippage
 * tolerance (price drift between quote and landing), with each token maximum padded by the same tolerance and
 * capped at what is available. Throws when the amounts buy no liquidity.
 */
export function orcaIncreaseFor(plan: Pick<OrcaOpenPlan, "pool" | "tickLower" | "tickUpper">, accounts: OrcaModifyLiquidityAccounts, availableA: bigint, availableB: bigint) {
  const { sqrtPriceX64 } = plan.pool.whirlpool;
  const full = orcaLiquidityForAmounts(sqrtPriceX64, plan.tickLower, plan.tickUpper, availableA, availableB);
  const liquidity = toleranceLiquidity(full, SLIPPAGE_BPS);
  if (liquidity <= 0n) throw new DexError("INVALID_REQUEST", "This amount is too small to add any liquidity to this range. Use a larger amount.");
  const required = orcaAmountsForLiquidityRoundUp(liquidity, sqrtPriceX64, plan.tickLower, plan.tickUpper);
  const cap = (need: bigint, available: bigint) => (need === 0n ? 0n : padAmountMax(need, available, SLIPPAGE_BPS));
  return { liquidity, instruction: orcaIncreaseLiquidityV2Instruction(accounts, { liquidity, tokenMaxA: cap(required.amountA, availableA), tokenMaxB: cap(required.amountB, availableB) }) };
}

/**
 * Assembles a deposit (open 2/2 and add): swap legs, then increase_liquidity_v2. Retries Jupiter route constraints on oversize.
 * Native SOL input: wrap the amount first, close the wSOL account last; `inputBefore` is the wSOL the wallet held before.
 */
export async function compileOrcaDeposit(deps: OrcaOpenDeps, plan: OrcaOpenPlan, owner: string, accounts: OrcaModifyLiquidityAccounts, blockhash: string, compactAtas: boolean,
  excludeDexes?: string, inputBefore = 0n) {
  let lastError: unknown;
  const lookupTables = openLookupTableReader(deps.connection);
  const wallet = new PublicKey(owner);
  const native = isNativeSolInput(plan.inputMint) ? nativeSolDepositInstructions(wallet, plan.amount, inputBefore) : { prefix: [], suffix: [] };
  // `excludeDexes`: the swap-leg retry's AMM to route around (routing only; slippage and the fee stay as built).
  for (const attempt of JUPITER_ROUTE_ATTEMPTS) {
    const constraints = excludeDexes ? { ...attempt, excludeDexes: mergeExcludeDexes(attempt.excludeDexes, excludeDexes) } : attempt;
    const legs = await depositSwapLegs({ sides: plan.sides, inputMint: plan.inputMint, owner, legBps: plan.legBps, constraints });
    const increase = orcaIncreaseFor(plan, accounts, legs.amountOf("a"), legs.amountOf("b"));
    const body = [...native.prefix, ...swapRouteInstructions(legs.routes, wallet), increase.instruction, ...native.suffix];
    const instructions = compactAtas ? await compactAtaInstructions(deps.connection, [cuLimit(ATOMIC_COMPUTE_UNIT_LIMIT), ...body]) : [cuLimit(ATOMIC_COMPUTE_UNIT_LIMIT), ...body];
    assertSwapOnlyFeeRule(instructions, deps.feeConfig());
    const tables = await lookupTables(legs.routes.flatMap((route) => Object.keys(route.addressesByLookupTableAddress ?? {}).map((key) => new PublicKey(key))));
    const compiled = compileCompactOpenTransaction({ payerKey: wallet, recentBlockhash: blockhash, instructions }, tables);
    try {
      assertOpenTransactionSize(compiled.transaction);
      return { instructions, tables: compiled.tables, transaction: compiled.transaction, liquidity: increase.liquidity };
    } catch (error) {
      lastError = error;
      if (!isTxOversizeError(error) || legs.routes.length === 0) throw error;
    }
  }
  throw lastError;
}

export type OrcaSetupBuilt = BuiltStep & { rent: OrcaOpenRent };

/** 1/2: the wallet's own ATAs + open_position_with_token_extensions, simulated; 2/2 is drafted first so rent is never paid for a dead end. */
export async function buildOrcaSetup(deps: OrcaOpenDeps, plan: OrcaOpenPlan, owner: string, positionMint: string): Promise<OrcaSetupBuilt> {
  const { connection } = deps;
  const state = await readOrcaWallet(connection, plan, owner, positionMint);
  if (state.positionInfo) throw new DexError("INVALID_REQUEST", "That position key is already in use on chain. Start the open again so a fresh one is created.");
  assertInputBalance(plan, state);
  const wallet = new PublicKey(owner);
  const mint = new PublicKey(positionMint);
  const [rent, allowance, latest] = await Promise.all([orcaOpenRent(connection, plan.pool, state), depositIntermediateRentAllowance(connection), connection.getLatestBlockhash("confirmed")]);
  // Draft 2/2 against the not-yet-created position so a dead-end route fails here, before any rent is paid.
  const draftAccounts = orcaModifyAccounts(plan.pool, wallet, mint, orcaPositionTokenAccount(mint, wallet), plan, state);
  await compileOrcaDeposit(deps, plan, owner, draftAccounts, latest.blockhash, false, undefined, state.inputBalance);
  const deposited = nativeSolSpend(plan.inputMint, plan.amount);
  const required = openSolNeed(orcaOpenSolParts(rent.totalLamports, allowance)) + deposited;
  if (state.walletLamports < required) {
    throw new DexError("INSUFFICIENT_FUNDS", `Not enough SOL: this open needs about ${sol(required)} SOL (${deposited ? `the ${sol(deposited)} SOL you deposit, ` : ""}position rent ${sol(rent.positionLamports)} SOL, refunded when you fully withdraw, plus ${sol(rent.tokenAccountLamports)} SOL for new token accounts, ${sol(allowance)} SOL for temporary swap accounts, network fees and a ${sol(BigInt(MIN_SOL_LAMPORTS))} SOL reserve), and your wallet has ${sol(state.walletLamports)} SOL. Add about ${sol(required - state.walletLamports)} SOL to open. Your wallet may also add a priority fee to each step, which must fit in your SOL.`);
  }
  const instructions = setupInstructions(plan, state, owner, positionMint);
  assertSwapOnlyFeeRule(instructions, deps.feeConfig());
  const position = orcaPositionPda(mint);
  const sim = await simulate(connection, compileV0(wallet, latest.blockhash, instructions), [position, wallet], state.slot, "position setup");
  const after = accountData(sim.accounts?.[0]);
  if (!after || sim.accounts?.[0]?.owner !== ORCA_WHIRLPOOL_PROGRAM_ID || !isOrcaPositionAccount(after)) {
    throw new DexError("UPSTREAM", "The setup simulation did not create the Orca position account, so nothing was sent.");
  }
  const created = decodeOrcaPosition(after);
  if (created.whirlpool !== plan.pool.poolId || created.positionMint !== positionMint || created.tickLowerIndex !== plan.tickLower || created.tickUpperIndex !== plan.tickUpper) {
    throw new DexError("UPSTREAM", "The simulated position does not match your pool or range, so nothing was sent.");
  }
  const solDebit = state.walletLamports - BigInt(sim.accounts?.[1]?.lamports ?? 0);
  if (solDebit > rent.totalLamports + OPEN_NETWORK_FEE_LAMPORTS) throw new DexError("UPSTREAM", "The setup simulation spends more SOL than the rent and fees shown, so nothing was sent.");
  const transaction = compileV0(wallet, latest.blockhash, setupInstructions(plan, state, owner, positionMint, measuredComputeUnitLimit(sim.unitsConsumed ?? 0)));
  assertOpenTransactionSize(transaction);
  return { transaction: encode(transaction), lastValidBlockHeight: latest.lastValidBlockHeight, rent };
}

/**
 * A position `owner` holds: the Position PDA of `positionMint` exists, belongs to the Whirlpool program (and `poolId`
 * when given), and the owner's associated NFT account (under the mint's own token program) holds the NFT.
 * Anything else is POSITION_NOT_FOUND, before anything is built.
 */
export async function readOwnedOrcaPosition(connection: Connection, positionMint: string, owner: string, poolId: string | null = null) {
  const mint = publicKey(positionMint, "position");
  const wallet = publicKey(owner, "wallet");
  const position = orcaPositionPda(mint);
  const { context, value: [positionInfo, mintInfo] } = await connection.getMultipleAccountsInfoAndContext([position, mint], "confirmed");
  if (!positionInfo || positionInfo.owner.toBase58() !== ORCA_WHIRLPOOL_PROGRAM_ID || !isOrcaPositionAccount(positionInfo.data) || !mintInfo) {
    throw new DexError("POSITION_NOT_FOUND", "The Orca position was not found on chain. If you just ran step 1 of 2, wait a few seconds for it to confirm and try again.");
  }
  const decoded = decodeOrcaPosition(positionInfo.data);
  if (decoded.positionMint !== mint.toBase58() || (poolId !== null && decoded.whirlpool !== poolId)) {
    throw new DexError("POSITION_NOT_FOUND", "That Orca position belongs to another pool.");
  }
  const nftProgram = mintInfo.owner;
  const nftAccount = getAssociatedTokenAddressSync(mint, wallet, true, nftProgram);
  const nftInfo = await connection.getAccountInfo(nftAccount, "confirmed");
  let held = false;
  if (nftInfo && nftInfo.owner.equals(nftProgram)) {
    const account = unpackAccount(nftAccount, nftInfo, nftProgram);
    held = account.owner.equals(wallet) && account.mint.equals(mint) && account.amount === 1n;
  }
  if (!held) throw new DexError("POSITION_NOT_FOUND", "That Orca position belongs to another wallet.");
  return { position: decoded, positionAddress: position, positionTokenAccount: nftAccount, nftProgram, slot: context.slot };
}

/** The position must be empty (a half-finished open) for 2/2 and the recovery close. */
export function assertEmptyOrcaPosition(position: OrcaPosition) {
  if (position.liquidity !== 0n) throw new DexError("INVALID_REQUEST", "That Orca position already holds liquidity, so it is not a half-finished open.");
}

/** 2/2: swap legs + increase_liquidity_v2 into the position 1/2 created, simulated against it. */
export async function buildOrcaDeposit(deps: OrcaOpenDeps, plan: OrcaOpenPlan, owner: string, positionMint: string): Promise<BuiltStep> {
  const { connection } = deps;
  const owned = await readOwnedOrcaPosition(connection, positionMint, owner, plan.pool.poolId);
  assertEmptyOrcaPosition(owned.position);
  const state = await readOrcaWallet(connection, plan, owner, positionMint);
  assertInputBalance(plan, state);
  if (!state.ataAExists || !state.ataBExists) throw new DexError("POSITION_NOT_FOUND", "Your pool token accounts from step 1 of 2 are missing. Wait for step 1 to confirm and try again.");
  const allowance = await depositIntermediateRentAllowance(connection);
  const depositNeed = allowance + SIGNATURE_LAMPORTS + nativeSolSpend(plan.inputMint, plan.amount);
  if (state.walletLamports < depositNeed) {
    throw new DexError("INSUFFICIENT_FUNDS", `Not enough SOL to finish step 2 of 2: add about ${sol(depositNeed - state.walletLamports)} SOL, or close the empty position to get its rent back.`);
  }
  const wallet = new PublicKey(owner);
  const latest = await connection.getLatestBlockhash("confirmed");
  const accounts = orcaModifyAccounts(plan.pool, wallet, new PublicKey(positionMint), owned.positionTokenAccount, plan, state);
  // A swap leg that fails in simulation gets one fresh quote (without the failing AMM when the logs name it).
  const { built, sim } = await withSwapLegSimulationRetry({
    dex: "orca-whirlpool", op: "open-2/2",
    build: async (excludeDexes) => {
      const next = await compileOrcaDeposit(deps, plan, owner, accounts, latest.blockhash, true, excludeDexes, state.inputBalance);
      return { built: next, programIds: next.instructions.map((ix) => ix.programId.toBase58()) };
    },
    simulate: (next) => simulate(connection, next.transaction, [owned.positionAddress, wallet, state.inputAta], state.slot, "deposit"),
  });
  const after = accountData(sim.accounts?.[0]);
  if (!after || !isOrcaPositionAccount(after) || decodeOrcaPosition(after).liquidity <= 0n) {
    throw new DexError("UPSTREAM", "The deposit simulation added no liquidity to the position, so nothing was sent.");
  }
  assertSimulatedDeposit(plan, state, sim, allowance, "deposit");
  const instructions = built.instructions.map((ix, index) => (index === 0 ? cuLimit(measuredComputeUnitLimit(sim.unitsConsumed ?? 0)) : ix));
  assertSwapOnlyFeeRule(instructions, deps.feeConfig());
  const transaction = compileCompactOpenTransaction({ payerKey: wallet, recentBlockhash: latest.blockhash, instructions }, built.tables).transaction;
  assertOpenTransactionSize(transaction);
  return { transaction: encode(transaction), lastValidBlockHeight: latest.lastValidBlockHeight };
}

/**
 * Recovery: close an empty position (2/2 failed or was abandoned). Only the requesting wallet's own position, only when
 * it holds no liquidity and no fees, and the rent of all three accounts goes back to that wallet.
 */
export async function buildOrcaCloseRefund(deps: Pick<OrcaOpenDeps, "connection" | "feeConfig">, positionMint: string, owner: string): Promise<BuiltStep & { refundLamports: bigint }> {
  const { connection } = deps;
  const owned = await readOwnedOrcaPosition(connection, positionMint, owner);
  assertEmptyOrcaPosition(owned.position);
  if (owned.position.feeOwedA !== 0n || owned.position.feeOwedB !== 0n) {
    throw new DexError("INVALID_REQUEST", "That Orca position still has fees to claim, so it can't be closed as an empty open.");
  }
  if (!owned.nftProgram.equals(TOKEN_2022_PROGRAM_ID)) {
    throw new DexError("UNSUPPORTED", "This Orca position was opened elsewhere with an older NFT type; close it on Orca.");
  }
  const wallet = new PublicKey(owner);
  const walletInfo = await connection.getAccountInfo(wallet, "confirmed");
  const latest = await connection.getLatestBlockhash("confirmed");
  const close = (units: number) => [cuLimit(units), orcaClosePositionWithTokenExtensionsInstruction({ positionAuthority: wallet, receiver: wallet, positionMint: new PublicKey(positionMint) })];
  assertSwapOnlyFeeRule(close(200_000), deps.feeConfig());
  const sim = await simulate(connection, compileV0(wallet, latest.blockhash, close(200_000)), [owned.positionAddress, wallet], owned.slot, "close");
  const refund = BigInt(sim.accounts?.[1]?.lamports ?? 0) - BigInt(walletInfo?.lamports ?? 0);
  if (refund <= 0n) throw new DexError("UPSTREAM", "The close simulation did not return the position rent, so nothing was sent.");
  const transaction = compileV0(wallet, latest.blockhash, close(measuredComputeUnitLimit(sim.unitsConsumed ?? 0)));
  assertOpenTransactionSize(transaction);
  return { transaction: encode(transaction), lastValidBlockHeight: latest.lastValidBlockHeight, refundLamports: refund };
}

/** Quoted range in UI prices (B per A) and the side the current price sits on. */
export function orcaQuotedRange(pool: OrcaPoolState, tickLower: number, tickUpper: number, price: (tick: number) => number) {
  return {
    range: { lowerPrice: price(tickLower), upperPrice: price(tickUpper), units: (tickUpper - tickLower) / pool.whirlpool.tickSpacing, tickLower, tickUpper },
    rangeSide: orcaRangeSide(pool.whirlpool.sqrtPriceX64, tickLower, tickUpper),
  };
}

export { orcaAmountsForLiquidity };
