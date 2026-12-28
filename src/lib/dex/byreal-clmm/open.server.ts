import "@/lib/engine-host";
import "server-only";

import { getAssociatedTokenAddressSync, TOKEN_2022_PROGRAM_ID, unpackAccount } from "@solana/spl-token";
import { PublicKey, type Connection, type TransactionInstruction } from "@solana/web3.js";
import { byrealAmountsForLiquidity, byrealLiquidityForAmounts, byrealSqrtPriceAtTick } from "@sofinance/engine/protocols/byreal/amounts";
import { BYREAL_ALLOWLISTED_POOLS, BYREAL_CLMM_PROGRAM_ID, BYREAL_JUPITER_DEX, BYREAL_MAX_TICK, BYREAL_MIN_TICK, BYREAL_PERSONAL_POSITION_LEN, BYREAL_TICK_ARRAY_FIRST_LEN, type ByrealAllowlistedPool } from "@sofinance/engine/protocols/byreal/constants";
import { byrealClosePositionInstruction, byrealIncreaseLiquidityInstruction, byrealOpenPositionInstruction, type ByrealLiquidityAccounts } from "@sofinance/engine/protocols/byreal/instructions";
import { byrealTickStorageQuote, decodeByrealAmmConfig, decodeByrealPersonalPosition, decodeByrealPool, isByrealPersonalPosition, type ByrealPersonalPosition, type ByrealPoolState } from "@sofinance/engine/protocols/byreal/layout";
import { byrealBitmapExtensionPda, byrealPersonalPositionPda, byrealTickArrayNeedsExtension, byrealTickArrayPda, byrealTickArrayStartIndex } from "@sofinance/engine/protocols/byreal/pda";
import { SLIPPAGE_BPS } from "@sofinance/engine/ids";
import type { SwapFeeConfig } from "@sofinance/engine/swap/fee";
import { requireInputFeeAccount, SwapFeeAccountMissingError } from "@sofinance/engine/swap/fee-accounts";
import type { OwnPool } from "@sofinance/engine/swap/own-pool";
import { ATOMIC_COMPUTE_UNIT_LIMIT, measuredComputeUnitLimit } from "@sofinance/engine/transaction-limits";
import { projectClmmSqrtAfterRoutes, sizeClmmIncrease, type TargetPoolHop } from "@sofinance/engine/clmm-increase-size";
import { dedupePresetsByWidth, resolvePresetRanges } from "@/lib/range-apr/preset-ranges";
import type { DexFeeStrategy, OpenRangePreset, OpenRequest } from "../adapter";
import { DexError } from "../errors";
import { withSwapLegSimulationRetry } from "../swap-sim-retry";
import {
  accountData, assertPoolMintUsable, assertSwapOnlyFeeRule, compileV0, cuLimit,
  encode, publicKey, simulate, sumRent,
  type BuiltStep, type DepositSide, type NewTokenAccount,
} from "../solana-step.server";
import {
  assertDepositInput, assertSimulatedDepositSpend, createMissingPoolAtas, inputProgramFor, missingPoolTokenAccountRents,
  ownerPoolTokenAccountsExist, poolTokenAtas, readOpenWallet, type OpenWalletState, type PoolTokenAtas, type PoolTokenAtasExist, type TwoTokenPool,
} from "../solana-open.server";
import { assertDepositStepFunds, buildSolanaOpenSetup, compileSwapDeposit, planDepositFee } from "../solana-open-flow.server";
import { byrealClmmDescriptor } from "./descriptor";

/**
 * What `open_position_with_token22_nft` funds with `with_metadata` true. The mint carries
 * MintCloseAuthority, a metadata pointer, and the token-metadata extension (name, symbol, uri).
 * A position opened on byreal.app is 460 bytes and 2,987,040 lamports (read 2026-12-05). Close
 * burns the NFT and closes that mint, so the extra rent comes back with the position.
 * The NFT account adds ImmutableOwner: 165 + the account-type byte + 4.
 */
const BYREAL_NFT_MINT_LEN = 460;
const BYREAL_NFT_ACCOUNT_LEN = 170;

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

type ByrealDepositPlan = {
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

function byrealListedPool(poolId: string): ByrealAllowlistedPool {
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

/** The pool as the shared open steps see it (side A = Byreal token 0). */
const byrealTwoTokenPool = (pool: ByrealPoolSnapshot): TwoTokenPool => ({
  poolId: pool.poolId, mintA: pool.state.mint0, mintB: pool.state.mint1, tokenProgramA: pool.tokenProgram0, tokenProgramB: pool.tokenProgram1,
});

/** Byreal derives the wallet's token accounts with `allowOwnerOffCurve` on. */
const BYREAL_OWNER_OFF_CURVE = true;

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

export function byrealDepositSplit(amount: bigint, sqrtPriceX64: bigint, tickLower: number, tickUpper: number): { a: bigint; b: bigint } {
  const unit = byrealAmountsForLiquidity(1n << 64n, sqrtPriceX64, tickLower, tickUpper, true);
  const valueA = (unit.amount0 * sqrtPriceX64 * sqrtPriceX64) >> 128n;
  const total = valueA + unit.amount1;
  if (total === 0n) throw new DexError("RANGE_UNSUPPORTED", "This range is too narrow to hold any liquidity. Pick a wider range.");
  const a = (amount * valueA) / total;
  return { a, b: amount - a };
}

export async function planByrealDeposit(
  deps: ByrealOpenDeps, request: Pick<OpenRequest, "owner" | "input" | "slippageBps">, pool: ByrealPoolSnapshot,
  range: { tickLower: number; tickUpper: number }, op: "open" | "add" = "open",
): Promise<ByrealDepositPlan> {
  publicKey(request.owner, "wallet");
  if ((pool.state.status & 1) !== 0) throw new DexError("UNSUPPORTED", "This Byreal pool is not accepting new liquidity right now.");
  const twoTokens = byrealTwoTokenPool(pool);
  assertDepositInput(request.input, request.slippageBps, twoTokens, {
    unsupportedToken: "This token can't be used for this Byreal position. Use SOL, USDC, USDT or one of the pool's two tokens.",
    slippageSubject: "Byreal deposits",
  });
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
  const { sides, legBps, platformFeeRaw } = planDepositFee({
    dexId: byrealClmmDescriptor.id, op, fees: deps.fees, feeConfig: deps.feeConfig, inputToken: request.input.token,
    split: [{ side: "a", mint: pool.state.mint0, spend: split.a }, { side: "b", mint: pool.state.mint1, spend: split.b }],
  });
  const feeWallet = deps.feeConfig().wallet;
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
    pool, ...range, amount, inputMint: request.input.token, inputProgram: inputProgramFor(twoTokens, request.input.token),
    sides, legBps, platformFeeRaw, feeAccount, ownPool, tickArrayLower, tickArrayUpper, extension, newTickArrays,
    tickGrowthBytes: storage.growthBytes,
  };
}

/** The wallet's token-0 / token-1 accounts, in Byreal's own 0/1 names for manage and harvest. */
export function poolTokenAccounts(pool: ByrealPoolSnapshot, owner: PublicKey) {
  const { ataA, ataB } = poolTokenAtas(byrealTwoTokenPool(pool), owner, BYREAL_OWNER_OFF_CURVE);
  return { ata0: ataA, ata1: ataB };
}

async function byrealPositionRent(connection: Connection): Promise<bigint> {
  const [position, mint, nft] = await Promise.all([
    connection.getMinimumBalanceForRentExemption(BYREAL_PERSONAL_POSITION_LEN, "confirmed"),
    connection.getMinimumBalanceForRentExemption(BYREAL_NFT_MINT_LEN, "confirmed"),
    connection.getMinimumBalanceForRentExemption(BYREAL_NFT_ACCOUNT_LEN, "confirmed"),
  ]);
  return BigInt(position + mint + nft);
}

type ByrealOpenRent = {
  positionLamports: bigint;
  tokenAccounts: NewTokenAccount[];
  tokenAccountLamports: bigint;
  tickArrayLamports: bigint;
  totalLamports: bigint;
};

export async function byrealOpenRent(connection: Connection, plan: ByrealDepositPlan, exists: PoolTokenAtasExist): Promise<ByrealOpenRent> {
  const [positionLamports, tokenAccounts, tickArrayEach, grownRent, emptyRent] = await Promise.all([
    byrealPositionRent(connection),
    missingPoolTokenAccountRents(connection, byrealTwoTokenPool(plan.pool), exists),
    plan.newTickArrays.length ? connection.getMinimumBalanceForRentExemption(BYREAL_TICK_ARRAY_FIRST_LEN, "confirmed") : Promise.resolve(0),
    plan.tickGrowthBytes ? connection.getMinimumBalanceForRentExemption(plan.tickGrowthBytes, "confirmed") : Promise.resolve(0),
    plan.tickGrowthBytes ? connection.getMinimumBalanceForRentExemption(0, "confirmed") : Promise.resolve(0),
  ]);
  const tokenAccountLamports = sumRent(tokenAccounts);
  // A new array's rent includes the account overhead. Growth onto an existing array is only the added bytes.
  const tickArrayLamports = BigInt(tickArrayEach) * BigInt(plan.newTickArrays.length) + BigInt(grownRent - emptyRent);
  return { positionLamports, tokenAccounts, tokenAccountLamports, tickArrayLamports, totalLamports: positionLamports + tokenAccountLamports + tickArrayLamports };
}

/** The wallet, its pool-token and input accounts, and the personal position PDA of `positionMint`. */
const readWallet = (connection: Connection, plan: ByrealDepositPlan, owner: string, positionMint: string): Promise<OpenWalletState> =>
  readOpenWallet(connection, byrealTwoTokenPool(plan.pool), plan, owner, byrealPersonalPositionPda(new PublicKey(positionMint)), BYREAL_OWNER_OFF_CURVE);

function liquidityAccounts(plan: ByrealDepositPlan, owner: PublicKey, nftMint: PublicKey, nftAccount: PublicKey, atas: PoolTokenAtas): ByrealLiquidityAccounts {
  const { state } = plan.pool;
  return {
    pool: new PublicKey(plan.pool.poolId), owner, nftMint, nftAccount,
    tickLower: plan.tickLower, tickUpper: plan.tickUpper, tickSpacing: state.tickSpacing,
    tokenAccount0: atas.ataA, tokenAccount1: atas.ataB,
    vault0: new PublicKey(state.vault0), vault1: new PublicKey(state.vault1),
    mint0: new PublicKey(state.mint0), mint1: new PublicKey(state.mint1),
  };
}

export function byrealIncreaseFor(
  plan: Pick<ByrealDepositPlan, "pool" | "tickLower" | "tickUpper">, accounts: ByrealLiquidityAccounts, available0: bigint, available1: bigint,
  routes: readonly TargetPoolHop[] = [],
) {
  const { state } = plan.pool;
  const sqrtPriceX64 = projectClmmSqrtAfterRoutes({
    poolId: plan.pool.poolId, mint0: state.mint0, mint1: state.mint1,
    sqrtPriceX64: state.sqrtPriceX64, poolLiquidity: state.liquidity, routes,
  });
  const sized = sizeClmmIncrease({
    math: {
      sqrtPriceAtTick: byrealSqrtPriceAtTick,
      liquidityForAmounts: (sqrt, amount0, amount1) => byrealLiquidityForAmounts(sqrt, plan.tickLower, plan.tickUpper, amount0, amount1),
      amountsForLiquidity: (liquidity, sqrt) => byrealAmountsForLiquidity(liquidity, sqrt, plan.tickLower, plan.tickUpper, true),
    },
    sqrtPriceX64, tickLower: plan.tickLower, tickUpper: plan.tickUpper, available0, available1, toleranceBps: SLIPPAGE_BPS,
  });
  if (sized.liquidity <= 0n) throw new DexError("INVALID_REQUEST", "This amount is too small to add any liquidity to this range. Use a larger amount.");
  return {
    liquidity: sized.liquidity,
    instruction: byrealIncreaseLiquidityInstruction(accounts, { liquidity: sized.liquidity, amount0Max: sized.amount0Max, amount1Max: sized.amount1Max }),
  };
}

/**
 * Assembles a deposit (open 2/2 and add) with the shared route retry; Byreal's part is increase_liquidity_v2, and its
 * swap legs prefer this pool for a swap of its own two tokens (`ownPool`). The native-SOL wrap is not a swap and is
 * not charged; `assertSwapOnlyFeeRule` allows that one own-account transfer.
 */
export async function compileByrealDeposit(
  deps: ByrealOpenDeps, plan: ByrealDepositPlan, owner: string, accounts: ByrealLiquidityAccounts, blockhash: string, compactAtas: boolean, excludeDexes?: string, inputBefore = 0n,
) {
  const built = await compileSwapDeposit({
    connection: deps.connection, assertFeeRule: byrealFeeRule(deps), plan, owner, blockhash, compactAtas, inputBefore, excludeDexes, ownPool: plan.ownPool,
    deposit: (amountOf, routes) => byrealIncreaseFor(plan, accounts, amountOf("a"), amountOf("b"), routes),
  });
  return { instructions: built.instructions, tables: built.tables, transaction: built.transaction, liquidity: built.deposit.liquidity };
}

/** Every Byreal transaction: no instruction touches the fee wallet except the swap legs' fee. */
const byrealFeeRule = (deps: Pick<ByrealOpenDeps, "feeConfig">) => (instructions: TransactionInstruction[]) => assertSwapOnlyFeeRule(instructions, deps.feeConfig());

function setupInstructions(plan: ByrealDepositPlan, state: OpenWalletState, owner: string, positionMint: string, units: number): TransactionInstruction[] {
  const wallet = new PublicKey(owner);
  const mint = new PublicKey(positionMint);
  const nftAccount = getAssociatedTokenAddressSync(mint, wallet, true, TOKEN_2022_PROGRAM_ID);
  return [
    cuLimit(units),
    ...createMissingPoolAtas(wallet, byrealTwoTokenPool(plan.pool), state),
    byrealOpenPositionInstruction(liquidityAccounts(plan, wallet, mint, nftAccount, state), { liquidity: 0n, amount0Max: 0n, amount1Max: 0n, withMetadata: true }),
  ];
}

type ByrealSetupBuilt = BuiltStep & { rent: ByrealOpenRent };

/** 1/2 (Byreal's setup strategy): the wallet's own ATAs + open_position_with_token22_nft with a fresh NFT mint. */
export async function buildByrealSetup(deps: ByrealOpenDeps, plan: ByrealDepositPlan, owner: string, positionMint: string): Promise<ByrealSetupBuilt> {
  const { connection } = deps;
  const wallet = new PublicKey(owner);
  const mint = new PublicKey(positionMint);
  return buildSolanaOpenSetup({
    connection,
    assertFeeRule: byrealFeeRule(deps),
    position: byrealPersonalPositionPda(mint),
    readWallet: () => readWallet(connection, plan, owner, positionMint),
    rent: (state) => byrealOpenRent(connection, plan, state),
    sharedStorageLamports: (rent) => rent.tickArrayLamports,
    draftDeposit: (state, blockhash) => {
      const nftAccount = getAssociatedTokenAddressSync(mint, wallet, true, TOKEN_2022_PROGRAM_ID);
      return compileByrealDeposit(deps, plan, owner, liquidityAccounts(plan, wallet, mint, nftAccount, state), blockhash, false, undefined, state.inputBalance);
    },
    setupInstructions: (state, units) => setupInstructions(plan, state, owner, positionMint, units),
    assertCreated: (account) => {
      const after = accountData(account);
      if (!after || account?.owner !== BYREAL_CLMM_PROGRAM_ID || !isByrealPersonalPosition(after)) {
        throw new DexError("UPSTREAM", "The setup simulation did not create the Byreal position account, so nothing was sent.");
      }
      const created = decodeByrealPersonalPosition(after);
      if (created.poolId !== plan.pool.poolId || created.nftMint !== positionMint || created.tickLower !== plan.tickLower || created.tickUpper !== plan.tickUpper || created.liquidity !== 0n) {
        throw new DexError("UPSTREAM", "The simulated position does not match your pool or range, so nothing was sent.");
      }
    },
  }, plan, owner);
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

function assertEmptyByrealPosition(position: ByrealPersonalPosition) {
  if (position.liquidity !== 0n || position.tokenFeesOwed0 !== 0n || position.tokenFeesOwed1 !== 0n) {
    throw new DexError("INVALID_REQUEST", "That Byreal position already holds liquidity, so it is not a half-finished open.");
  }
}

export async function buildByrealDeposit(deps: ByrealOpenDeps, plan: ByrealDepositPlan, owner: string, positionMint: string): Promise<BuiltStep> {
  const { connection } = deps;
  const owned = await readOwnedByrealPosition(connection, positionMint, owner, plan.pool.poolId);
  assertEmptyByrealPosition(owned.position);
  const state = await readWallet(connection, plan, owner, positionMint);
  const allowance = await assertDepositStepFunds(connection, plan, state);
  const wallet = new PublicKey(owner);
  const latest = await connection.getLatestBlockhash("confirmed");
  const accounts = liquidityAccounts(plan, wallet, new PublicKey(positionMint), owned.positionTokenAccount, state);
  const { built, sim } = await withSwapLegSimulationRetry({
    dex: "byreal-clmm", op: "open-2/2",
    build: async (excludeDexes) => {
      const next = await compileByrealDeposit(deps, plan, owner, accounts, latest.blockhash, true, excludeDexes, state.inputBalance);
      return { built: next, programIds: next.instructions.map((ix) => ix.programId.toBase58()) };
    },
    simulate: (next) => simulate(connection, next.transaction, [owned.positionAddress, wallet, state.inputAta], state.slot, "deposit", "byreal-clmm"),
  });
  const after = accountData(sim.accounts?.[0]);
  if (!after || !isByrealPersonalPosition(after) || decodeByrealPersonalPosition(after).liquidity !== built.liquidity) {
    throw new DexError("UPSTREAM", "The deposit simulation did not add the liquidity, so nothing was sent.");
  }
  assertSimulatedDepositSpend(plan, state, sim, allowance, "deposit");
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

/** Whether `owner` already holds the pool's two token accounts (the quote has no position key yet). */
export const ownerTokenAccountsExist = (connection: Connection, pool: ByrealPoolSnapshot, owner: string) =>
  ownerPoolTokenAccountsExist(connection, byrealTwoTokenPool(pool), owner, BYREAL_OWNER_OFF_CURVE);
