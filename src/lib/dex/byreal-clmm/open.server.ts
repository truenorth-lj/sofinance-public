import "@/lib/engine-host";
import "server-only";

import { createAssociatedTokenAccountIdempotentInstruction, getAssociatedTokenAddressSync, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID, unpackAccount } from "@solana/spl-token";
import { PublicKey, type AccountInfo, type Connection, type TransactionInstruction } from "@solana/web3.js";
import { byrealAmountsForLiquidity, byrealAmountsWithinPriceBand, byrealLiquidityWithinPriceBand } from "@sofinance/engine/protocols/byreal/amounts";
import { BYREAL_ALLOWLISTED_POOLS, BYREAL_CLMM_PROGRAM_ID, BYREAL_JUPITER_DEX, BYREAL_MAX_TICK, BYREAL_MIN_TICK, BYREAL_PERSONAL_POSITION_LEN, BYREAL_TICK_ARRAY_FIRST_LEN, type ByrealAllowlistedPool } from "@sofinance/engine/protocols/byreal/constants";
import { byrealClosePositionInstruction, byrealIncreaseLiquidityInstruction, byrealOpenPositionInstruction, type ByrealLiquidityAccounts } from "@sofinance/engine/protocols/byreal/instructions";
import { byrealTickStorageQuote, decodeByrealAmmConfig, decodeByrealPersonalPosition, decodeByrealPool, isByrealPersonalPosition, type ByrealPersonalPosition, type ByrealPoolState } from "@sofinance/engine/protocols/byreal/layout";
import { byrealBitmapExtensionPda, byrealPersonalPositionPda, byrealTickArrayNeedsExtension, byrealTickArrayPda, byrealTickArrayStartIndex } from "@sofinance/engine/protocols/byreal/pda";
import { MIN_SOL_LAMPORTS, SLIPPAGE_BPS } from "@sofinance/engine/ids";
import type { SwapFeeConfig } from "@sofinance/engine/swap/fee";
import { requireInputFeeAccount, SwapFeeAccountMissingError } from "@sofinance/engine/swap/fee-accounts";
import type { OwnPool } from "@sofinance/engine/swap/own-pool";
import { swapRouteInstructions } from "@sofinance/engine/swap/instructions";
import { JUPITER_ROUTE_ATTEMPTS, isTxOversizeError } from "@sofinance/engine/jupiter-route-retry";
import { assertOpenTransactionSize, compactAtaInstructions, compileCompactOpenTransaction, openLookupTableReader } from "@sofinance/engine/open-transaction";
import { ATOMIC_COMPUTE_UNIT_LIMIT, measuredComputeUnitLimit } from "@sofinance/engine/transaction-limits";
import { padAmountMax, toleranceLiquidity } from "@sofinance/engine/quote-math";
import { dedupePresetsByWidth } from "@/lib/meteora-range-apr";
import { resolvePresetRanges } from "@/lib/range-apr/preset-ranges";
import type { DexFeeStrategy, OpenRangePreset, OpenRequest } from "../adapter";
import { SOLANA_DEPOSIT_EXTRA_INPUTS } from "../deposit-inputs";
import { assertDepositInputBalance, assertSimulatedInputSpend, isNativeSolInput, nativeSolDepositInstructions, nativeSolSpend } from "../native-sol-input";
import { DexError } from "../errors";
import { assertFeeWalletConfigured } from "../fee-wallet.server";
import { openSolNeed, type OpenSolParts } from "../sol-need";
import { mergeExcludeDexes, withSwapLegSimulationRetry } from "../swap-sim-retry";
import {
  OPEN_NETWORK_FEE_LAMPORTS, SIGNATURE_LAMPORTS, accountData, assertPoolMintUsable, assertSwapOnlyFeeRule, compileV0, cuLimit,
  depositIntermediateRentAllowance, depositSwapLegs, encode, missingTokenAccountRents, publicKey, simulate, sol, sumRent, tokenAccount,
  type BuiltStep, type DepositSide, type NewTokenAccount,
} from "../solana-step.server";
import { feeRuleBps } from "../types";
import { byrealClmmDescriptor } from "./descriptor";

/**
 * What `open_position_with_token22_nft` funds with `with_metadata` true. The mint carries
 * MintCloseAuthority, a metadata pointer, and the token-metadata extension (name, symbol, uri).
 * A position opened on byreal.app is 460 bytes and 2,987,040 lamports (read 2026-12-05). Close
 * burns the NFT and closes that mint, so the extra rent comes back with the position.
 * The NFT account adds ImmutableOwner: 165 + the account-type byte + 4.
 */
export const BYREAL_NFT_MINT_LEN = 460;
export const BYREAL_NFT_ACCOUNT_LEN = 170;

export type ByrealOpenDeps = {
  connection: Connection;
  fees: DexFeeStrategy;
  feeConfig: () => SwapFeeConfig;
};

export type ByrealPoolSnapshot = {
  poolId: string;
  spec: ByrealAllowlistedPool;
  state: ByrealPoolState;
  config: { protocolFeeRate: number; tradeFeeRate: number; fundFeeRate: number };
  tokenProgram0: string;
  tokenProgram1: string;
};

export type ByrealDepositPlan = {
  pool: ByrealPoolSnapshot;
  tickLower: number;
  tickUpper: number;
  amount: bigint;
  inputMint: string;
  inputProgram: string;
  sides: DepositSide<"a" | "b">[];
  legBps: number;
  platformFeeRaw: bigint;
  /** Fee wallet ATA for the input mint when any leg is swapped. Null when nothing is swapped. */
  feeAccount: string | null;
  ownPool: OwnPool;
  tickArrayLower: PublicKey;
  tickArrayUpper: PublicKey;
  extension: PublicKey | null;
  newTickArrays: PublicKey[];
  /** Extra tick-state bytes grown onto arrays that already exist, or onto a new array past its first tick. */
  tickGrowthBytes: number;
};

export function byrealListedPool(poolId: string): ByrealAllowlistedPool {
  const spec = BYREAL_ALLOWLISTED_POOLS.find((pool) => pool.poolAddress === poolId);
  if (!spec) throw new DexError("UNSUPPORTED", "That pool is not available on Byreal in SoFinance.");
  return spec;
}

export async function readByrealPool(deps: ByrealOpenDeps, poolId: string): Promise<ByrealPoolSnapshot> {
  const spec = byrealListedPool(poolId);
  const poolKey = new PublicKey(spec.poolAddress);
  const poolInfo = await deps.connection.getAccountInfo(poolKey, "confirmed");
  if (!poolInfo || poolInfo.owner.toBase58() !== BYREAL_CLMM_PROGRAM_ID) throw new DexError("UNSUPPORTED", "That account is not a Byreal pool.");
  let state: ByrealPoolState;
  try {
    state = decodeByrealPool(poolInfo.data);
  } catch {
    throw new DexError("UPSTREAM", "The Byreal pool account could not be read.");
  }
  if (state.mint0 !== spec.mintA || state.mint1 !== spec.mintB) throw new DexError("UNSUPPORTED", "That Byreal pool does not match the listed token pair.");
  const configInfo = await deps.connection.getAccountInfo(new PublicKey(state.ammConfig), "confirmed");
  if (!configInfo) throw new DexError("UPSTREAM", "The Byreal pool's fee config could not be read.");
  let config: ReturnType<typeof decodeByrealAmmConfig>;
  try {
    config = decodeByrealAmmConfig(configInfo.data);
  } catch {
    throw new DexError("UPSTREAM", "The Byreal pool's fee config could not be read.");
  }
  const [mint0, mint1] = await deps.connection.getMultipleAccountsInfo([new PublicKey(state.mint0), new PublicKey(state.mint1)], "confirmed");
  const checked0 = assertPoolMintUsable(state.mint0, mint0 ?? null, mint0?.owner.toBase58() ?? "", "Byreal pool");
  const checked1 = assertPoolMintUsable(state.mint1, mint1 ?? null, mint1?.owner.toBase58() ?? "", "Byreal pool");
  if (checked0.decimals !== state.decimals0 || checked1.decimals !== state.decimals1) {
    throw new DexError("UPSTREAM", "The Byreal pool's token decimals do not match the mints.");
  }
  return {
    poolId: spec.poolAddress, spec, state, tokenProgram0: mint0!.owner.toBase58(), tokenProgram1: mint1!.owner.toBase58(),
    config: { protocolFeeRate: config.protocolFeeRate, tradeFeeRate: config.tradeFeeRate, fundFeeRate: config.fundFeeRate },
  };
}

function tickBounds(spacing: number) {
  const min = Math.ceil(BYREAL_MIN_TICK / spacing) * spacing;
  const max = Math.floor(BYREAL_MAX_TICK / spacing) * spacing;
  return { min, max };
}

export function byrealOpenPresets(pool: ByrealPoolSnapshot): OpenRangePreset[] {
  const { tickCurrent, sqrtPriceX64, tickSpacing, decimals0, decimals1 } = pool.state;
  return dedupePresetsByWidth(resolvePresetRanges({
    tickCurrent, sqrtPriceX64: sqrtPriceX64.toString(), decimalsA: decimals0, decimalsB: decimals1, tickSpacing,
  })).map((preset) => ({
    id: preset.id, lowerUnit: preset.tickLower, upperUnit: preset.tickUpper, units: (preset.tickUpper - preset.tickLower) / tickSpacing,
    priceLower: preset.priceLower, priceUpper: preset.priceUpper,
  }));
}

export function byrealRequestRange(request: Pick<OpenRequest, "range">, pool: ByrealPoolSnapshot): { tickLower: number; tickUpper: number } {
  const { tickSpacing } = pool.state;
  const { range } = request;
  if (range.kind === "preset") {
    const preset = byrealOpenPresets(pool).find((item) => item.id === range.presetId);
    if (!preset) throw new DexError("RANGE_UNSUPPORTED", `The "${range.presetId}" range is not offered for this pool.`);
    return { tickLower: preset.lowerUnit, tickUpper: preset.upperUnit };
  }
  const bounds = tickBounds(tickSpacing);
  if (!Number.isInteger(range.lower) || !Number.isInteger(range.upper) || range.upper <= range.lower) {
    throw new DexError("INVALID_REQUEST", "The range must be whole ticks with the upper tick above the lower tick.");
  }
  if (range.lower % tickSpacing !== 0 || range.upper % tickSpacing !== 0) {
    throw new DexError("INVALID_REQUEST", `Both range ticks must be multiples of this pool's tick spacing (${tickSpacing}).`);
  }
  if (range.lower < bounds.min || range.upper > bounds.max) throw new DexError("INVALID_REQUEST", "The range is outside the ticks this pool allows.");
  return { tickLower: range.lower, tickUpper: range.upper };
}

function assertDepositInput(input: OpenRequest["input"], pool: ByrealPoolSnapshot, slippageBps: number) {
  const allowed = [pool.state.mint0, pool.state.mint1, ...SOLANA_DEPOSIT_EXTRA_INPUTS.map((token) => token.id)];
  if (!allowed.includes(input.token)) {
    throw new DexError("INPUT_TOKEN_UNSUPPORTED", "This token can't be used for this Byreal position. Use SOL, USDC, USDT or one of the pool's two tokens.");
  }
  if (!/^\d+$/.test(input.amountRaw) || BigInt(input.amountRaw) <= 0n) {
    throw new DexError("INVALID_REQUEST", "The deposit amount must be a whole number of the token's smallest units, above zero.");
  }
  if (slippageBps !== SLIPPAGE_BPS) {
    throw new DexError("INVALID_REQUEST", `Byreal deposits use a fixed ${SLIPPAGE_BPS / 100}% slippage limit; send slippageBps ${SLIPPAGE_BPS}.`);
  }
}

export function byrealDepositSplit(amount: bigint, sqrtPriceX64: bigint, tickLower: number, tickUpper: number): { a: bigint; b: bigint } {
  const unit = byrealAmountsForLiquidity(1n << 64n, sqrtPriceX64, tickLower, tickUpper, true);
  const valueA = (unit.amount0 * sqrtPriceX64 * sqrtPriceX64) >> 128n;
  const total = valueA + unit.amount1;
  if (total === 0n) throw new DexError("RANGE_UNSUPPORTED", "This range is too narrow to hold any liquidity. Pick a wider range.");
  const a = (amount * valueA) / total;
  return { a, b: amount - a };
}

function inputProgramFor(pool: ByrealPoolSnapshot, mint: string): string {
  if (mint === pool.state.mint0) return pool.tokenProgram0;
  if (mint === pool.state.mint1) return pool.tokenProgram1;
  return TOKEN_PROGRAM_ID.toBase58();
}

export async function planByrealDeposit(
  deps: ByrealOpenDeps, request: Pick<OpenRequest, "owner" | "input" | "slippageBps">, pool: ByrealPoolSnapshot,
  range: { tickLower: number; tickUpper: number }, op: "open" | "add" = "open",
): Promise<ByrealDepositPlan> {
  publicKey(request.owner, "wallet");
  if ((pool.state.status & 1) !== 0) throw new DexError("UNSUPPORTED", "This Byreal pool is not accepting new liquidity right now.");
  assertDepositInput(request.input, pool, request.slippageBps);
  const { tickSpacing } = pool.state;
  const lowerStart = byrealTickArrayStartIndex(range.tickLower, tickSpacing);
  const upperStart = byrealTickArrayStartIndex(range.tickUpper, tickSpacing);
  const poolKey = new PublicKey(pool.poolId);
  const tickArrayLower = byrealTickArrayPda(poolKey, lowerStart);
  const tickArrayUpper = byrealTickArrayPda(poolKey, upperStart);
  const needsExtension = byrealTickArrayNeedsExtension(lowerStart, tickSpacing) || byrealTickArrayNeedsExtension(upperStart, tickSpacing);
  const extension = needsExtension ? byrealBitmapExtensionPda(poolKey) : null;
  const unique = [...new Map([tickArrayLower, tickArrayUpper].map((key) => [key.toBase58(), key])).values()];
  const existing = await deps.connection.getMultipleAccountsInfo([...(extension ? [extension] : []), ...unique], "confirmed");
  if (extension && !existing[0]) throw new DexError("UPSTREAM", "This pool's tick map is missing on chain, so the position was not built.");
  const arrayInfos = extension ? existing.slice(1) : existing;
  const newTickArrays = unique.filter((_, index) => !arrayInfos[index]);
  const storage = byrealTickStorageQuote(unique.map((key, index) => ({
    data: arrayInfos[index]?.data ?? null,
    start: key.equals(tickArrayLower) ? lowerStart : upperStart,
    ticks: [range.tickLower, range.tickUpper],
  })), tickSpacing);
  const amount = BigInt(request.input.amountRaw);
  const split = byrealDepositSplit(amount, pool.state.sqrtPriceX64, range.tickLower, range.tickUpper);
  const sides = ([
    { side: "a" as const, mint: pool.state.mint0, spend: split.a },
    { side: "b" as const, mint: pool.state.mint1, spend: split.b },
  ]).filter((item) => item.spend > 0n).map((item) => ({ ...item, swapped: item.mint !== request.input.token }));
  const legBps = feeRuleBps(deps.fees.policy[op]);
  const feeWallet = deps.feeConfig().wallet;
  assertFeeWalletConfigured({ dexId: byrealClmmDescriptor.id, op, charges: legBps > 0, feeWallet: feeWallet?.toBase58() ?? null });
  // Orca's rule: floor each swapped leg on its own. A fee on the summed spend can be 1 raw unit higher.
  const platformFeeRaw = legBps ? sides.filter((side) => side.swapped).reduce((sum, side) => sum + deps.fees.feeFor(op, side.spend), 0n) : 0n;
  // Jupiter still sends platformFeeBps when the raw fee floors to 0, so the fee ATA is required whenever a leg is swapped.
  let feeAccount: string | null = null;
  if (legBps > 0 && feeWallet && sides.some((side) => side.swapped)) {
    try {
      feeAccount = (await requireInputFeeAccount(deps.connection, feeWallet, new PublicKey(request.input.token))).toBase58();
    } catch (error) {
      if (error instanceof SwapFeeAccountMissingError) throw new DexError("INPUT_TOKEN_UNSUPPORTED", error.message);
      throw error;
    }
  }
  const ownPool: OwnPool = { poolId: pool.poolId, mintA: pool.state.mint0, mintB: pool.state.mint1, dex: BYREAL_JUPITER_DEX };
  return {
    pool, ...range, amount, inputMint: request.input.token, inputProgram: inputProgramFor(pool, request.input.token),
    sides, legBps, platformFeeRaw, feeAccount, ownPool, tickArrayLower, tickArrayUpper, extension, newTickArrays,
    tickGrowthBytes: storage.growthBytes,
  };
}

export function poolTokenAccounts(pool: ByrealPoolSnapshot, owner: PublicKey) {
  return {
    ata0: getAssociatedTokenAddressSync(new PublicKey(pool.state.mint0), owner, true, new PublicKey(pool.tokenProgram0)),
    ata1: getAssociatedTokenAddressSync(new PublicKey(pool.state.mint1), owner, true, new PublicKey(pool.tokenProgram1)),
  };
}

export async function byrealPositionRent(connection: Connection): Promise<bigint> {
  const [position, mint, nft] = await Promise.all([
    connection.getMinimumBalanceForRentExemption(BYREAL_PERSONAL_POSITION_LEN, "confirmed"),
    connection.getMinimumBalanceForRentExemption(BYREAL_NFT_MINT_LEN, "confirmed"),
    connection.getMinimumBalanceForRentExemption(BYREAL_NFT_ACCOUNT_LEN, "confirmed"),
  ]);
  return BigInt(position + mint + nft);
}

export type ByrealOpenRent = {
  positionLamports: bigint;
  tokenAccounts: NewTokenAccount[];
  tokenAccountLamports: bigint;
  tickArrayLamports: bigint;
  totalLamports: bigint;
};

export async function byrealOpenRent(connection: Connection, plan: ByrealDepositPlan, exists: { ata0: boolean; ata1: boolean }): Promise<ByrealOpenRent> {
  const missing = [...(exists.ata0 ? [] : [plan.pool.state.mint0]), ...(exists.ata1 ? [] : [plan.pool.state.mint1])];
  const [positionLamports, tokenAccounts, tickArrayEach, grownRent, emptyRent] = await Promise.all([
    byrealPositionRent(connection),
    missingTokenAccountRents(connection, missing),
    plan.newTickArrays.length ? connection.getMinimumBalanceForRentExemption(BYREAL_TICK_ARRAY_FIRST_LEN, "confirmed") : Promise.resolve(0),
    plan.tickGrowthBytes ? connection.getMinimumBalanceForRentExemption(plan.tickGrowthBytes, "confirmed") : Promise.resolve(0),
    plan.tickGrowthBytes ? connection.getMinimumBalanceForRentExemption(0, "confirmed") : Promise.resolve(0),
  ]);
  const tokenAccountLamports = sumRent(tokenAccounts);
  // A new array's rent includes the account overhead. Growth onto an existing array is only the added bytes.
  const tickArrayLamports = BigInt(tickArrayEach) * BigInt(plan.newTickArrays.length) + BigInt(grownRent - emptyRent);
  return { positionLamports, tokenAccounts, tokenAccountLamports, tickArrayLamports, totalLamports: positionLamports + tokenAccountLamports + tickArrayLamports };
}

export const byrealOpenSolParts = (rentLamports: bigint, swapAccountsLamports: bigint): OpenSolParts => ({
  rentLamports, networkFeeLamports: OPEN_NETWORK_FEE_LAMPORTS, swapAccountsLamports, reserveLamports: BigInt(MIN_SOL_LAMPORTS),
});

type WalletState = {
  walletLamports: bigint;
  ata0: PublicKey; ata1: PublicKey; inputAta: PublicKey;
  ata0Exists: boolean; ata1Exists: boolean;
  inputBalance: bigint;
  positionInfo: AccountInfo<Buffer> | null;
  slot: number;
};

async function readWallet(connection: Connection, plan: ByrealDepositPlan, owner: string, positionMint: string): Promise<WalletState> {
  const wallet = new PublicKey(owner);
  const { ata0, ata1 } = poolTokenAccounts(plan.pool, wallet);
  const inputAta = getAssociatedTokenAddressSync(new PublicKey(plan.inputMint), wallet, true, new PublicKey(plan.inputProgram));
  const position = byrealPersonalPositionPda(new PublicKey(positionMint));
  const { context, value } = await connection.getMultipleAccountsInfoAndContext([wallet, ata0, ata1, inputAta, position], "confirmed");
  const [walletInfo, ata0Info, ata1Info, inputInfo, positionInfo] = value;
  const a = tokenAccount(ata0Info ?? null, ata0, wallet, plan.pool.state.mint0, plan.pool.tokenProgram0);
  const b = tokenAccount(ata1Info ?? null, ata1, wallet, plan.pool.state.mint1, plan.pool.tokenProgram1);
  const input = tokenAccount(inputInfo ?? null, inputAta, wallet, plan.inputMint, plan.inputProgram);
  return {
    walletLamports: BigInt(walletInfo?.lamports ?? 0), ata0, ata1, inputAta, ata0Exists: a.exists, ata1Exists: b.exists,
    inputBalance: input.amount, positionInfo: positionInfo ?? null, slot: context.slot,
  };
}

/** The input covers the amount: the token account, or for native SOL the wallet's SOL (plus `solNeedLamports`). */
function assertInputBalance(plan: ByrealDepositPlan, state: WalletState, solNeedLamports = 0n) {
  assertDepositInputBalance({ inputMint: plan.inputMint, amount: plan.amount, tokenBalance: state.inputBalance, walletLamports: state.walletLamports, solNeedLamports });
}

/** After simulation: the SOL debit cap (plus the deposit itself for native SOL) and the input-account spend. */
export function assertSimulatedByrealDeposit(
  plan: Pick<ByrealDepositPlan, "amount" | "inputMint" | "inputProgram">,
  state: { inputAta: PublicKey; inputBalance: bigint; walletLamports: bigint },
  sim: { accounts?: ({ lamports: number; data: string[] } | null)[] | null },
  allowance: bigint,
  what: string,
) {
  const solDebit = state.walletLamports - BigInt(sim.accounts?.[1]?.lamports ?? 0);
  if (solDebit > allowance + nativeSolSpend(plan.inputMint, plan.amount)) throw new DexError("UPSTREAM", `The ${what} simulation spends more SOL than allowed, so nothing was sent.`);
  const inputAfter = accountData(sim.accounts?.[2]);
  const inputProgram = new PublicKey(plan.inputProgram);
  const remaining = inputAfter ? unpackAccount(state.inputAta, { data: inputAfter, owner: inputProgram, lamports: 0, executable: false }, inputProgram).amount : 0n;
  assertSimulatedInputSpend({ inputMint: plan.inputMint, amount: plan.amount, before: state.inputBalance, after: remaining, what });
}

function liquidityAccounts(plan: ByrealDepositPlan, owner: PublicKey, nftMint: PublicKey, nftAccount: PublicKey, atas: { ata0: PublicKey; ata1: PublicKey }): ByrealLiquidityAccounts {
  const { state } = plan.pool;
  return {
    pool: new PublicKey(plan.pool.poolId), owner, nftMint, nftAccount,
    tickLower: plan.tickLower, tickUpper: plan.tickUpper, tickSpacing: state.tickSpacing,
    tokenAccount0: atas.ata0, tokenAccount1: atas.ata1,
    vault0: new PublicKey(state.vault0), vault1: new PublicKey(state.vault1),
    mint0: new PublicKey(state.mint0), mint1: new PublicKey(state.mint1),
  };
}

/**
 * The `increase_liquidity_v2` for what is available, sized below it by `SLIPPAGE_BPS` of liquidity. With
 * `priceToleranceBps`, the liquidity also fits every pool price within that many bps of the current one, and each
 * amountMax covers the most that side can need inside the band (never more than is available), so a pool price that
 * moves between prepare and landing does not trip PriceSlippageCheck. Without it (open, add) the sizing is at the
 * current price only, as before.
 */
export function byrealIncreaseFor(
  plan: Pick<ByrealDepositPlan, "pool" | "tickLower" | "tickUpper">, accounts: ByrealLiquidityAccounts, available0: bigint, available1: bigint,
  options: { priceToleranceBps?: number } = {},
) {
  const { sqrtPriceX64 } = plan.pool.state;
  const band = options.priceToleranceBps ?? 0;
  const full = byrealLiquidityWithinPriceBand(sqrtPriceX64, plan.tickLower, plan.tickUpper, available0, available1, band);
  const liquidity = toleranceLiquidity(full, SLIPPAGE_BPS);
  if (liquidity <= 0n) throw new DexError("INVALID_REQUEST", "This amount is too small to add any liquidity to this range. Use a larger amount.");
  const required = byrealAmountsWithinPriceBand(liquidity, sqrtPriceX64, plan.tickLower, plan.tickUpper, band);
  const cap = (need: bigint, available: bigint) => (need === 0n ? 0n : padAmountMax(need, available, SLIPPAGE_BPS));
  return {
    liquidity,
    instruction: byrealIncreaseLiquidityInstruction(accounts, { liquidity, amount0Max: cap(required.amount0, available0), amount1Max: cap(required.amount1, available1) }),
  };
}

/**
 * Assembles a deposit (open 2/2 and add): swap legs, then increase_liquidity_v2.
 * Native SOL input: wrap the amount first, close the wSOL account last. `inputBefore` is the
 * wSOL the wallet held before this deposit; 0 closes the account afterwards. The wrap is not a
 * swap and is not charged. `assertSwapOnlyFeeRule` allows that one own-account transfer.
 */
export async function compileByrealDeposit(
  deps: ByrealOpenDeps, plan: ByrealDepositPlan, owner: string, accounts: ByrealLiquidityAccounts, blockhash: string, compactAtas: boolean, excludeDexes?: string, inputBefore = 0n,
) {
  let lastError: unknown;
  const lookupTables = openLookupTableReader(deps.connection);
  const wallet = new PublicKey(owner);
  const native = isNativeSolInput(plan.inputMint) ? nativeSolDepositInstructions(wallet, plan.amount, inputBefore) : { prefix: [], suffix: [] };
  for (const attempt of JUPITER_ROUTE_ATTEMPTS) {
    const constraints = excludeDexes ? { ...attempt, excludeDexes: mergeExcludeDexes(attempt.excludeDexes, excludeDexes) } : attempt;
    const legs = await depositSwapLegs({ sides: plan.sides, inputMint: plan.inputMint, owner, legBps: plan.legBps, constraints, ownPool: plan.ownPool });
    const increase = byrealIncreaseFor(plan, accounts, legs.amountOf("a"), legs.amountOf("b"));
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

function setupInstructions(plan: ByrealDepositPlan, state: WalletState, owner: string, positionMint: string, units = ATOMIC_COMPUTE_UNIT_LIMIT): TransactionInstruction[] {
  const wallet = new PublicKey(owner);
  const mint = new PublicKey(positionMint);
  const nftAccount = getAssociatedTokenAddressSync(mint, wallet, true, TOKEN_2022_PROGRAM_ID);
  return [
    cuLimit(units),
    ...(state.ata0Exists ? [] : [createAssociatedTokenAccountIdempotentInstruction(wallet, state.ata0, wallet, new PublicKey(plan.pool.state.mint0), new PublicKey(plan.pool.tokenProgram0))]),
    ...(state.ata1Exists ? [] : [createAssociatedTokenAccountIdempotentInstruction(wallet, state.ata1, wallet, new PublicKey(plan.pool.state.mint1), new PublicKey(plan.pool.tokenProgram1))]),
    byrealOpenPositionInstruction(liquidityAccounts(plan, wallet, mint, nftAccount, state), { liquidity: 0n, amount0Max: 0n, amount1Max: 0n, withMetadata: true }),
  ];
}

export type ByrealSetupBuilt = BuiltStep & { rent: ByrealOpenRent };

export async function buildByrealSetup(deps: ByrealOpenDeps, plan: ByrealDepositPlan, owner: string, positionMint: string): Promise<ByrealSetupBuilt> {
  const { connection } = deps;
  const state = await readWallet(connection, plan, owner, positionMint);
  if (state.positionInfo) throw new DexError("INVALID_REQUEST", "That position key is already in use on chain. Start the open again so a fresh one is created.");
  assertInputBalance(plan, state);
  const wallet = new PublicKey(owner);
  const mint = new PublicKey(positionMint);
  const [rent, allowance, latest] = await Promise.all([
    byrealOpenRent(connection, plan, { ata0: state.ata0Exists, ata1: state.ata1Exists }),
    depositIntermediateRentAllowance(connection),
    connection.getLatestBlockhash("confirmed"),
  ]);
  const nftAccount = getAssociatedTokenAddressSync(mint, wallet, true, TOKEN_2022_PROGRAM_ID);
  await compileByrealDeposit(deps, plan, owner, liquidityAccounts(plan, wallet, mint, nftAccount, state), latest.blockhash, false, undefined, state.inputBalance);
  const deposited = nativeSolSpend(plan.inputMint, plan.amount);
  const required = openSolNeed(byrealOpenSolParts(rent.totalLamports, allowance)) + deposited;
  if (state.walletLamports < required) {
    throw new DexError("INSUFFICIENT_FUNDS", `Not enough SOL: this open needs about ${sol(required)} SOL (${deposited ? `the ${sol(deposited)} SOL you deposit, ` : ""}position rent ${sol(rent.positionLamports)} SOL, refunded when you fully withdraw, plus ${sol(rent.tokenAccountLamports)} SOL for new token accounts, ${sol(rent.tickArrayLamports)} SOL for shared tick-array storage, ${sol(allowance)} SOL for temporary swap accounts, network fees and a ${sol(BigInt(MIN_SOL_LAMPORTS))} SOL reserve), and your wallet has ${sol(state.walletLamports)} SOL. Add about ${sol(required - state.walletLamports)} SOL to open. Your wallet may also add a priority fee to each step, which must fit in your SOL.`);
  }
  const instructions = setupInstructions(plan, state, owner, positionMint);
  assertSwapOnlyFeeRule(instructions, deps.feeConfig());
  const position = byrealPersonalPositionPda(mint);
  const sim = await simulate(connection, compileV0(wallet, latest.blockhash, instructions), [position, wallet], state.slot, "position setup");
  const after = accountData(sim.accounts?.[0]);
  if (!after || sim.accounts?.[0]?.owner !== BYREAL_CLMM_PROGRAM_ID || !isByrealPersonalPosition(after)) {
    throw new DexError("UPSTREAM", "The setup simulation did not create the Byreal position account, so nothing was sent.");
  }
  const created = decodeByrealPersonalPosition(after);
  if (created.poolId !== plan.pool.poolId || created.nftMint !== positionMint || created.tickLower !== plan.tickLower || created.tickUpper !== plan.tickUpper || created.liquidity !== 0n) {
    throw new DexError("UPSTREAM", "The simulated position does not match your pool or range, so nothing was sent.");
  }
  const solDebit = state.walletLamports - BigInt(sim.accounts?.[1]?.lamports ?? 0);
  if (solDebit > rent.totalLamports + OPEN_NETWORK_FEE_LAMPORTS) throw new DexError("UPSTREAM", "The setup simulation spends more SOL than the rent and fees shown, so nothing was sent.");
  const transaction = compileV0(wallet, latest.blockhash, setupInstructions(plan, state, owner, positionMint, measuredComputeUnitLimit(sim.unitsConsumed ?? 0)));
  assertOpenTransactionSize(transaction);
  return { transaction: encode(transaction), lastValidBlockHeight: latest.lastValidBlockHeight, rent };
}

export async function readOwnedByrealPosition(connection: Connection, positionMint: string, owner: string, poolId: string | null = null) {
  const mint = publicKey(positionMint, "position");
  const wallet = publicKey(owner, "wallet");
  const position = byrealPersonalPositionPda(mint);
  const { context, value: [positionInfo, mintInfo] } = await connection.getMultipleAccountsInfoAndContext([position, mint], "confirmed");
  if (!positionInfo || positionInfo.owner.toBase58() !== BYREAL_CLMM_PROGRAM_ID || !isByrealPersonalPosition(positionInfo.data) || !mintInfo) {
    throw new DexError("POSITION_NOT_FOUND", "The Byreal position was not found on chain. If you just ran step 1 of 2, wait a few seconds for it to confirm and try again.");
  }
  const decoded = decodeByrealPersonalPosition(positionInfo.data);
  if (decoded.nftMint !== mint.toBase58() || (poolId !== null && decoded.poolId !== poolId)) {
    throw new DexError("POSITION_NOT_FOUND", "That Byreal position belongs to another pool.");
  }
  const nftProgram = mintInfo.owner;
  const nftAccount = getAssociatedTokenAddressSync(mint, wallet, true, nftProgram);
  const nftInfo = await connection.getAccountInfo(nftAccount, "confirmed");
  let held = false;
  if (nftInfo && nftInfo.owner.equals(nftProgram)) {
    const account = unpackAccount(nftAccount, nftInfo, nftProgram);
    held = account.owner.equals(wallet) && account.mint.equals(mint) && account.amount === 1n;
  }
  if (!held) throw new DexError("POSITION_NOT_FOUND", "That Byreal position belongs to another wallet.");
  return { position: decoded, positionAddress: position, positionTokenAccount: nftAccount, nftProgram, lamports: BigInt(positionInfo.lamports), slot: context.slot };
}

export function assertEmptyByrealPosition(position: ByrealPersonalPosition) {
  if (position.liquidity !== 0n || position.tokenFeesOwed0 !== 0n || position.tokenFeesOwed1 !== 0n) {
    throw new DexError("INVALID_REQUEST", "That Byreal position already holds liquidity, so it is not a half-finished open.");
  }
}

export async function buildByrealDeposit(deps: ByrealOpenDeps, plan: ByrealDepositPlan, owner: string, positionMint: string): Promise<BuiltStep> {
  const { connection } = deps;
  const owned = await readOwnedByrealPosition(connection, positionMint, owner, plan.pool.poolId);
  assertEmptyByrealPosition(owned.position);
  const state = await readWallet(connection, plan, owner, positionMint);
  assertInputBalance(plan, state);
  if (!state.ata0Exists || !state.ata1Exists) throw new DexError("POSITION_NOT_FOUND", "Your pool token accounts from step 1 of 2 are missing. Wait for step 1 to confirm and try again.");
  const allowance = await depositIntermediateRentAllowance(connection);
  const depositNeed = allowance + SIGNATURE_LAMPORTS + nativeSolSpend(plan.inputMint, plan.amount);
  if (state.walletLamports < depositNeed) {
    throw new DexError("INSUFFICIENT_FUNDS", `Not enough SOL to finish step 2 of 2: add about ${sol(depositNeed - state.walletLamports)} SOL, or close the empty position to get its rent back.`);
  }
  const wallet = new PublicKey(owner);
  const latest = await connection.getLatestBlockhash("confirmed");
  const accounts = liquidityAccounts(plan, wallet, new PublicKey(positionMint), owned.positionTokenAccount, state);
  const { built, sim } = await withSwapLegSimulationRetry({
    dex: "byreal-clmm", op: "open-2/2",
    build: async (excludeDexes) => {
      const next = await compileByrealDeposit(deps, plan, owner, accounts, latest.blockhash, true, excludeDexes, state.inputBalance);
      return { built: next, programIds: next.instructions.map((ix) => ix.programId.toBase58()) };
    },
    simulate: (next) => simulate(connection, next.transaction, [owned.positionAddress, wallet, state.inputAta], state.slot, "deposit"),
  });
  const after = accountData(sim.accounts?.[0]);
  if (!after || !isByrealPersonalPosition(after) || decodeByrealPersonalPosition(after).liquidity !== built.liquidity) {
    throw new DexError("UPSTREAM", "The deposit simulation did not add the liquidity, so nothing was sent.");
  }
  assertSimulatedByrealDeposit(plan, state, sim, allowance, "deposit");
  return { transaction: encode(built.transaction), lastValidBlockHeight: latest.lastValidBlockHeight };
}

export async function buildByrealCloseRefund(deps: ByrealOpenDeps, positionMint: string, owner: string): Promise<BuiltStep> {
  const owned = await readOwnedByrealPosition(deps.connection, positionMint, owner, null);
  if (!BYREAL_ALLOWLISTED_POOLS.some((pool) => pool.poolAddress === owned.position.poolId)) {
    throw new DexError("UNSUPPORTED", "That Byreal position is not in a pool SoFinance can close.");
  }
  assertEmptyByrealPosition(owned.position);
  const wallet = new PublicKey(owner);
  const latest = await deps.connection.getLatestBlockhash("confirmed");
  const instructions = [
    cuLimit(ATOMIC_COMPUTE_UNIT_LIMIT),
    byrealClosePositionInstruction({ owner: wallet, nftMint: new PublicKey(positionMint), nftAccount: owned.positionTokenAccount, nftTokenProgram: owned.nftProgram }),
  ];
  assertSwapOnlyFeeRule(instructions, deps.feeConfig());
  const sim = await simulate(deps.connection, compileV0(wallet, latest.blockhash, instructions), [owned.positionAddress], owned.slot, "close");
  if (accountData(sim.accounts?.[0])) throw new DexError("UPSTREAM", "The close simulation did not remove the position, so nothing was sent.");
  const transaction = compileV0(wallet, latest.blockhash, [
    cuLimit(measuredComputeUnitLimit(sim.unitsConsumed ?? 0)),
    instructions[1]!,
  ]);
  return { transaction: encode(transaction), lastValidBlockHeight: latest.lastValidBlockHeight };
}

export async function ownerTokenAccountsExist(connection: Connection, pool: ByrealPoolSnapshot, owner: string) {
  const wallet = publicKey(owner, "wallet");
  const { ata0, ata1 } = poolTokenAccounts(pool, wallet);
  const [a, b] = await connection.getMultipleAccountsInfo([ata0, ata1], "confirmed");
  return {
    ata0: tokenAccount(a ?? null, ata0, wallet, pool.state.mint0, pool.tokenProgram0).exists,
    ata1: tokenAccount(b ?? null, ata1, wallet, pool.state.mint1, pool.tokenProgram1).exists,
  };
}
