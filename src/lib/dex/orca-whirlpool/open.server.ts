import "@/lib/engine-host";
import "server-only";

import { getAssociatedTokenAddressSync, TOKEN_2022_PROGRAM_ID, unpackAccount } from "@solana/spl-token";
import { PublicKey, type AccountInfo, type Connection, type TransactionInstruction } from "@solana/web3.js";
import { decodeWhirlpool, orcaTickArrayAddress, orcaTickArrayStartIndex, type WhirlpoolState } from "@sofinance/engine/protocols/orca/accounts";
import { ORCA_ALLOWLISTED_POOLS, ORCA_WHIRLPOOL_PROGRAM_ID, ORCA_WHIRLPOOLS_CONFIG, type OrcaAllowlistedPool } from "@sofinance/engine/protocols/orca/constants";
import {
  orcaClosePositionWithTokenExtensionsInstruction, orcaIncreaseLiquidityV2Instruction, orcaOpenPositionWithTokenExtensionsInstruction, orcaPositionPda,
  orcaPositionTokenAccount, type OrcaModifyLiquidityAccounts,
} from "@sofinance/engine/protocols/orca/instructions";
import { orcaAmountsForLiquidityRoundUp, orcaLiquidityForAmounts } from "@sofinance/engine/protocols/orca/liquidity";
import { decodeOrcaPosition, isOrcaPositionAccount, ORCA_MAX_TICK, ORCA_MIN_TICK, orcaRangeSide, orcaTickIndexToSqrtPrice, type OrcaPosition } from "@sofinance/engine/protocols/orca/position";
import { projectClmmSqrtAfterRoutes, sizeClmmIncrease, type TargetPoolHop } from "@sofinance/engine/clmm-increase-size";
import { SLIPPAGE_BPS } from "@sofinance/engine/ids";
import type { SwapFeeConfig } from "@sofinance/engine/swap/fee";
import { withSwapLegSimulationRetry } from "../swap-sim-retry";
import { scaledUiMultiplierFromMint } from "@sofinance/engine/scaled-ui-multiplier";
import { dedupePresetsByWidth, resolvePresetRanges } from "@/lib/range-apr/preset-ranges";
import type { DexFeeStrategy, OpenRangePreset, OpenRequest } from "../adapter";
import { DexError } from "../errors";
import {
  accountData, assertPoolMintUsable, assertSwapOnlyFeeRule, cuLimit, encode, publicKey, simulate, sumRent, type BuiltStep, type DepositSide, type NewTokenAccount,
} from "../solana-step.server";
import {
  assertDepositInput, assertSimulatedDepositSpend, buildRefundingClose, createMissingPoolAtas, inputProgramFor, missingPoolTokenAccountRents, ownerPoolTokenAccountsExist,
  poolTokenAtas, readOpenWallet, type OpenWalletState, type PoolTokenAtasExist, type TwoTokenPool,
} from "../solana-open.server";
import { assertDepositStepFunds, buildSolanaOpenSetup, compileSwapDeposit, finishAtMeasuredUnits, planDepositFee } from "../solana-open-flow.server";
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

type OrcaSide = "a" | "b";

type OrcaOpenPlan = {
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
const ORCA_POSITION_ACCOUNT_SIZES = Object.freeze({ position: 216, mint: 202, tokenAccount: 170 });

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

/** The pool as the shared open steps see it (side A = Whirlpool token A). */
export const orcaTwoTokenPool = (pool: OrcaPoolState): TwoTokenPool => ({
  poolId: pool.poolId, mintA: pool.whirlpool.tokenMintA, mintB: pool.whirlpool.tokenMintB, tokenProgramA: pool.tokenProgramA, tokenProgramB: pool.tokenProgramB,
});

/** Orca derives the wallet's token accounts with `allowOwnerOffCurve` on. */
const ORCA_OWNER_OFF_CURVE = true;

/** Lowest / highest initializable tick on this pool's spacing. */
function orcaTickBounds(tickSpacing: number) {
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
  const twoTokens = orcaTwoTokenPool(pool);
  assertDepositInput(request.input, request.slippageBps, twoTokens, {
    unsupportedToken: "This token can't be used for this Orca position. Use SOL, USDC, USDT or one of the pool's two tokens.",
    slippageSubject: "Orca deposits",
  });
  const arrays = await checkOrcaTickArrays(deps.connection, pool, range.tickLower, range.tickUpper);
  const amount = BigInt(request.input.amountRaw);
  const split = orcaDepositSplit(amount, pool, range.tickLower, range.tickUpper);
  const { sides, legBps, platformFeeRaw } = planDepositFee({
    dexId: orcaWhirlpoolDescriptor.id, op, fees: deps.fees, feeConfig: deps.feeConfig, inputToken: request.input.token,
    split: [{ side: "a", mint: pool.whirlpool.tokenMintA, spend: split.a }, { side: "b", mint: pool.whirlpool.tokenMintB, spend: split.b }],
  });
  return {
    pool, ...range, ...arrays, amount, inputMint: request.input.token, inputProgram: inputProgramFor(twoTokens, request.input.token), sides, legBps, platformFeeRaw,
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

type OrcaOpenRent = { positionLamports: bigint; tokenAccounts: NewTokenAccount[]; tokenAccountLamports: bigint; totalLamports: bigint };

export const poolTokenAccounts = (pool: OrcaPoolState, owner: PublicKey) => poolTokenAtas(orcaTwoTokenPool(pool), owner, ORCA_OWNER_OFF_CURVE);

export const missingOrcaPoolTokenAccounts = (connection: Connection, pool: OrcaPoolState, exists: PoolTokenAtasExist) =>
  missingPoolTokenAccountRents(connection, orcaTwoTokenPool(pool), exists);

export async function orcaOpenRent(connection: Connection, pool: OrcaPoolState, exists: PoolTokenAtasExist): Promise<OrcaOpenRent> {
  const [positionLamports, tokenAccounts] = await Promise.all([orcaPositionRent(connection), missingOrcaPoolTokenAccounts(connection, pool, exists)]);
  const tokenAccountLamports = sumRent(tokenAccounts);
  return { positionLamports, tokenAccounts, tokenAccountLamports, totalLamports: positionLamports + tokenAccountLamports };
}

/** Whether `owner` already holds the pool's two token accounts (the quote has no position key yet). */
export const ownerOrcaTokenAccountsExist = (connection: Connection, pool: OrcaPoolState, owner: string) =>
  ownerPoolTokenAccountsExist(connection, orcaTwoTokenPool(pool), owner, ORCA_OWNER_OFF_CURVE);

/** The wallet, its pool-token and input accounts, and the Position PDA of `positionMint`. */
export const readOrcaWallet = (connection: Connection, plan: OrcaOpenPlan, owner: string, positionMint: string): Promise<OpenWalletState> =>
  readOpenWallet(connection, orcaTwoTokenPool(plan.pool), plan, owner, orcaPositionPda(new PublicKey(positionMint)), ORCA_OWNER_OFF_CURVE);

function setupInstructions(plan: OrcaOpenPlan, state: OpenWalletState, owner: string, positionMint: string, units: number): TransactionInstruction[] {
  const wallet = new PublicKey(owner);
  return [
    cuLimit(units),
    ...createMissingPoolAtas(wallet, orcaTwoTokenPool(plan.pool), state),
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
export function orcaIncreaseFor(
  plan: Pick<OrcaOpenPlan, "pool" | "tickLower" | "tickUpper">, accounts: OrcaModifyLiquidityAccounts, availableA: bigint, availableB: bigint,
  routes: readonly TargetPoolHop[] = [],
) {
  const { whirlpool } = plan.pool;
  const sqrtPriceX64 = projectClmmSqrtAfterRoutes({
    poolId: plan.pool.poolId, mint0: whirlpool.tokenMintA, mint1: whirlpool.tokenMintB,
    sqrtPriceX64: whirlpool.sqrtPriceX64, poolLiquidity: whirlpool.liquidity, routes,
  });
  const sized = sizeClmmIncrease({
    math: {
      sqrtPriceAtTick: orcaTickIndexToSqrtPrice,
      liquidityForAmounts: (sqrt, amount0, amount1) => orcaLiquidityForAmounts(sqrt, plan.tickLower, plan.tickUpper, amount0, amount1),
      amountsForLiquidity: (liquidity, sqrt) => {
        const amounts = orcaAmountsForLiquidityRoundUp(liquidity, sqrt, plan.tickLower, plan.tickUpper);
        return { amount0: amounts.amountA, amount1: amounts.amountB };
      },
    },
    sqrtPriceX64, tickLower: plan.tickLower, tickUpper: plan.tickUpper, available0: availableA, available1: availableB, toleranceBps: SLIPPAGE_BPS,
  });
  if (sized.liquidity <= 0n) throw new DexError("INVALID_REQUEST", "This amount is too small to add any liquidity to this range. Use a larger amount.");
  return { liquidity: sized.liquidity, instruction: orcaIncreaseLiquidityV2Instruction(accounts, { liquidity: sized.liquidity, tokenMaxA: sized.amount0Max, tokenMaxB: sized.amount1Max }) };
}

/** Assembles a deposit (open 2/2 and add) with the shared route retry; Orca's part is increase_liquidity_v2. */
export async function compileOrcaDeposit(deps: OrcaOpenDeps, plan: OrcaOpenPlan, owner: string, accounts: OrcaModifyLiquidityAccounts, blockhash: string, compactAtas: boolean,
  excludeDexes?: string, inputBefore = 0n) {
  const built = await compileSwapDeposit({
    connection: deps.connection, assertFeeRule: orcaFeeRule(deps), plan, owner, blockhash, compactAtas, inputBefore, excludeDexes,
    deposit: (amountOf, routes) => orcaIncreaseFor(plan, accounts, amountOf("a"), amountOf("b"), routes),
  });
  return { instructions: built.instructions, tables: built.tables, transaction: built.transaction, liquidity: built.deposit.liquidity };
}

/** Every Orca transaction: no instruction touches the fee wallet except the swap legs' fee. */
const orcaFeeRule = (deps: Pick<OrcaOpenDeps, "feeConfig">) => (instructions: TransactionInstruction[]) => assertSwapOnlyFeeRule(instructions, deps.feeConfig());

type OrcaSetupBuilt = BuiltStep & { rent: OrcaOpenRent };

/** 1/2 (Orca's setup strategy): the wallet's own ATAs + open_position_with_token_extensions with a fresh position mint. */
export async function buildOrcaSetup(deps: OrcaOpenDeps, plan: OrcaOpenPlan, owner: string, positionMint: string): Promise<OrcaSetupBuilt> {
  const { connection } = deps;
  const wallet = new PublicKey(owner);
  const mint = new PublicKey(positionMint);
  return buildSolanaOpenSetup({
    connection,
    assertFeeRule: orcaFeeRule(deps),
    position: orcaPositionPda(mint),
    readWallet: () => readOrcaWallet(connection, plan, owner, positionMint),
    rent: (state) => orcaOpenRent(connection, plan.pool, state),
    sharedStorageLamports: () => null,
    draftDeposit: (state, blockhash) => compileOrcaDeposit(
      deps, plan, owner, orcaModifyAccounts(plan.pool, wallet, mint, orcaPositionTokenAccount(mint, wallet), plan, state), blockhash, false, undefined, state.inputBalance,
    ),
    setupInstructions: (state, units) => setupInstructions(plan, state, owner, positionMint, units),
    assertCreated: (account) => {
      const after = accountData(account);
      if (!after || account?.owner !== ORCA_WHIRLPOOL_PROGRAM_ID || !isOrcaPositionAccount(after)) {
        throw new DexError("UPSTREAM", "The setup simulation did not create the Orca position account, so nothing was sent.");
      }
      const created = decodeOrcaPosition(after);
      if (created.whirlpool !== plan.pool.poolId || created.positionMint !== positionMint || created.tickLowerIndex !== plan.tickLower || created.tickUpperIndex !== plan.tickUpper) {
        throw new DexError("UPSTREAM", "The simulated position does not match your pool or range, so nothing was sent.");
      }
    },
  }, plan, owner);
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
  const allowance = await assertDepositStepFunds(connection, plan, state);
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
    simulate: (next) => simulate(connection, next.transaction, [owned.positionAddress, wallet, state.inputAta], state.slot, "deposit", "orca-whirlpool"),
  });
  const after = accountData(sim.accounts?.[0]);
  if (!after || !isOrcaPositionAccount(after) || decodeOrcaPosition(after).liquidity <= 0n) {
    throw new DexError("UPSTREAM", "The deposit simulation added no liquidity to the position, so nothing was sent.");
  }
  assertSimulatedDepositSpend(plan, state, sim, allowance, "deposit");
  const transaction = finishAtMeasuredUnits({ built, unitsConsumed: sim.unitsConsumed, wallet, blockhash: latest.blockhash, assertFeeRule: orcaFeeRule(deps) });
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
  return buildRefundingClose({
    connection, wallet, position: owned.positionAddress, slot: owned.slot,
    closeInstruction: orcaClosePositionWithTokenExtensionsInstruction({ positionAuthority: wallet, receiver: wallet, positionMint: new PublicKey(positionMint) }),
    assertFeeRule: (instructions) => assertSwapOnlyFeeRule(instructions, deps.feeConfig()),
  });
}

/** Quoted range in UI prices (B per A) and the side the current price sits on. */
export function orcaQuotedRange(pool: OrcaPoolState, tickLower: number, tickUpper: number, price: (tick: number) => number) {
  return {
    range: { lowerPrice: price(tickLower), upperPrice: price(tickUpper), units: (tickUpper - tickLower) / pool.whirlpool.tickSpacing, tickLower, tickUpper },
    rangeSide: orcaRangeSide(pool.whirlpool.sqrtPriceX64, tickLower, tickUpper),
  };
}

