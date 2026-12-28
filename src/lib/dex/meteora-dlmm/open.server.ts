import "@/lib/engine-host";
import "server-only";

import { PublicKey, type AccountInfo, type Connection, type TransactionInstruction } from "@solana/web3.js";
import { decodeLbPair, type LbPairState } from "@sofinance/engine/protocols/meteora/accounts";
import { METEORA_DLMM_PROGRAM_ID } from "@sofinance/engine/protocols/meteora/constants";
import { decodeMeteoraPosition, isMeteoraPositionAccount, meteoraPositionLiquidity, type MeteoraPosition } from "@sofinance/engine/protocols/meteora/position";
import { scaledUiMultiplierFromMint } from "@sofinance/engine/scaled-ui-multiplier";
import { mintAccountHint } from "@sofinance/engine/valuation/multiplier-sources/token2022-scaled-ui";
import type { MultiplierHint } from "@sofinance/engine/valuation/types";
import {
  meteoraAddLiquidityByStrategy2Instruction, meteoraClosePosition2Instruction, meteoraInitializePositionInstruction, meteoraMaxActiveBinSlippage, meteoraSpotSplit,
} from "@sofinance/engine/protocols/meteora/open";
import { fetchMeteoraPositionRent, readMeteoraOpenAccounts } from "@sofinance/engine/protocols/meteora/rent";
import { checkMeteoraPoolMint, meteoraPoolTokenPrograms, type MeteoraMintRestriction } from "@sofinance/engine/protocols/meteora/token";
import { SLIPPAGE_BPS } from "@sofinance/engine/ids";
import type { SwapFeeConfig } from "@sofinance/engine/swap/fee";
import { shortAddress as short } from "@/lib/format/address";
import { binTickSqrtPriceX64 } from "@/lib/range-apr/meteora-liquidity";
import { meteoraPresetRanges } from "@/lib/dex/meteora-dlmm/range-apr";
import { assertMeteoraFeeRule } from "@/lib/dex/meteora-dlmm/fee-rule";
import type { DexFeeStrategy, OpenRangePreset, OpenRequest } from "../adapter";
import { DexError } from "../errors";
import {
  SIGNATURE_LAMPORTS, accountData, compileV0, cuLimit, depositIntermediateRentAllowance, encode,
  publicKey, simulate, sol, sumRent, tokenAccount, type BuiltStep, type NewTokenAccount,
} from "../solana-step.server";

// Generic step helpers moved to ../solana-step.server (shared with Orca); re-exported for this DEX's callers and tests.
export {
   SIGNATURE_LAMPORTS, accountData, compileV0, cuLimit, depositIntermediateRentAllowance, encode, publicKey, simulate,
  sol, sumRent, tokenAccount, type BuiltStep,
};
import {
  assertDepositInput, assertSimulatedDepositSpend, buildRefundingClose, createMissingPoolAtas, inputProgramFor, missingPoolTokenAccountRents,
  ownerPoolTokenAccountsExist, poolTokenAtas, readOpenWallet, type OpenWalletState, type PoolTokenAtasExist, type TwoTokenPool,
} from "../solana-open.server";
import { assertDepositStepFunds, buildSolanaOpenSetup, compileSwapDeposit, finishAtMeasuredUnits, planDepositFee } from "../solana-open-flow.server";
import { meteoraDlmmDescriptor } from "./descriptor";
import type { ListedMeteoraPool } from "./pools.server";

/**
 * Meteora DLMM open, behind the shared DEX contract (DESIGN.md §3 PR4). Two wallet steps plus a recovery:
 *   1/2 setup    `initialize_position` (fresh browser-held position keypair cosigns) + the wallet's own pool-token
 *                ATAs (SPL or Token-2022 per the LbPair flags). The wallet pays the position rent (~0.0419 SOL for
 *                70 bins), refunded by `close_position2`. No swap, no fee.
 *   2/2 deposit  Jupiter legs for the part of the input that is not already a pool token (fee = Jupiter
 *                `platformFeeBps` in the input mint, into the fee wallet's pre-existing ATA), then
 *                `add_liquidity_by_strategy2` (Spot), with the pool's bitmap extension when the range needs it.
 *                Native SOL input is wrapped first and its wSOL account closed after (../native-sol-input).
 *   recovery     `close_position2` on an empty position: rent back to the owner.
 * Before anything is built: the pool must be listed (pools.server.ts) and match chain, both mints pass
 * `checkMeteoraPoolMint` (no transfer hook / pause / transfer fee), the range is at most 70 bins, every bin array it
 * covers already exists and, past the default bitmap, so does the bitmap extension. Every transaction runs
 * `assertMeteoraFeeRule` (no instruction touching the fee wallet, no bare SOL transfer). Nothing here signs or sends.
 */

const MAX_OPEN_BINS = 70;

export type MeteoraOpenDeps = {
  connection: Connection;
  fees: DexFeeStrategy;
  feeConfig: () => SwapFeeConfig;
  listedPool: (poolId: string) => Promise<ListedMeteoraPool | null>;
};

export type MeteoraPoolState = {
  poolId: string;
  lbPair: LbPairState;
  tokenProgramX: string;
  tokenProgramY: string;
  decimalsX: number;
  decimalsY: number;
  slot: number;
  multiplierX?: number;
  multiplierY?: number;
  /** Serializable multiplier facts from the same mint read (`mintAccountHint`), for registry valuation (X3-5). */
  mintHintX?: MultiplierHint;
  mintHintY?: MultiplierHint;
};

export type MeteoraOpenPlan = {
  pool: MeteoraPoolState;
  lowerBinId: number;
  upperBinId: number;
  width: number;
  bitmapExtension: PublicKey | null;
  positionRentLamports: bigint;
  amount: bigint;
  inputMint: string;
  inputProgram: string;
  /** Spend per pool side; a side equal to the input mint is kept, the other is swapped (and charged). */
  sides: { side: "x" | "y"; mint: string; spend: bigint; swapped: boolean }[];
  /** Fee bps per swap leg, from the fee policy (0 only for a policy of "none"; a charging policy without a fee wallet throws). */
  legBps: number;
  platformFeeRaw: bigint;
};



export { meteoraBinIdAtPrice, meteoraBinUiPrice } from "./bin-price";

const RESTRICTION_TEXT: Record<MeteoraMintRestriction, string> = {
  transfer_hook: "runs its issuer's transfer hook on every transfer",
  paused: "has transfers paused by its issuer",
  transfer_fee: "charges a transfer fee",
};

/**
 * The Token-2022 guard (PM 11/1 item 2): both pool mints, read fresh, must be owned by the program the LbPair
 * declares and carry no transfer hook, pause or transfer fee. Runs before open (here) and before add / withdraw
 * (PR6, same helper).
 */
function assertMeteoraPoolMintsUsable(
  lbPair: LbPairState, mintX: AccountInfo<Buffer> | null, mintY: AccountInfo<Buffer> | null,
) {
  const { tokenProgramX, tokenProgramY } = meteoraPoolTokenPrograms(lbPair);
  const checked = ([[lbPair.tokenXMint, mintX, tokenProgramX], [lbPair.tokenYMint, mintY, tokenProgramY]] as const).map(([mint, info, program]) => {
    try {
      return { address: mint, ...checkMeteoraPoolMint(mint, info, program) };
    } catch (error) {
      throw new DexError("UPSTREAM", `This pool's token ${short(mint)} could not be checked on chain: ${error instanceof Error ? error.message : String(error)}.`);
    }
  });
  for (const { address, restrictions } of checked) {
    if (restrictions.length) {
      throw new DexError("TOKEN_RESTRICTED", `This pool's token ${short(address)} ${restrictions.map((r) => RESTRICTION_TEXT[r]).join(" and ")}, so SoFinance can't move it safely. Nothing was built.`);
    }
  }
  const multiplierX = scaledUiMultiplierFromMint(checked[0]!.mint);
  const multiplierY = scaledUiMultiplierFromMint(checked[1]!.mint);
  const mintHintX = mintAccountHint(lbPair.tokenXMint, mintX);
  const mintHintY = mintAccountHint(lbPair.tokenYMint, mintY);
  return {
    tokenProgramX, tokenProgramY, decimalsX: checked[0]!.mint.decimals, decimalsY: checked[1]!.mint.decimals,
    ...(multiplierX !== undefined ? { multiplierX } : {}),
    ...(multiplierY !== undefined ? { multiplierY } : {}),
    ...(mintHintX ? { mintHintX } : {}),
    ...(mintHintY ? { mintHintY } : {}),
  };
}

/** The pool as the shared open steps see it (side A = LbPair token X). */
export const meteoraTwoTokenPool = (pool: MeteoraPoolState): TwoTokenPool => ({
  poolId: pool.poolId, mintA: pool.lbPair.tokenXMint, mintB: pool.lbPair.tokenYMint, tokenProgramA: pool.tokenProgramX, tokenProgramB: pool.tokenProgramY,
});

/** Meteora derives the wallet's token accounts with `allowOwnerOffCurve` off (an off-curve owner throws). */
const METEORA_OWNER_OFF_CURVE = false;

/** Pool (listed + on-chain LbPair) and both mints, one batched read. */
export async function readMeteoraPool(
  deps: Pick<MeteoraOpenDeps, "connection" | "listedPool">, poolId: string, options: { requireListed: boolean } = { requireListed: true },
): Promise<MeteoraPoolState> {
  const poolKey = publicKey(poolId, "pool id");
  // Opening and adding need a listed pool. Withdraw and claim do not (PR6): a pool dropped from the list must never trap funds.
  const listed = options.requireListed ? await deps.listedPool(poolId) : null;
  if (options.requireListed && !listed) throw new DexError("UNSUPPORTED", "This Meteora pool is not on SoFinance's pool list, so it can't be opened here yet.");
  const { context, value: [info] } = await deps.connection.getMultipleAccountsInfoAndContext([poolKey], "confirmed");
  if (!info || info.owner.toBase58() !== METEORA_DLMM_PROGRAM_ID) throw new DexError("UPSTREAM", "This Meteora pool account was not found on chain.");
  const lbPair = decodeLbPair(info.data);
  const mints = [lbPair.tokenXMint, lbPair.tokenYMint];
  if (listed && (!listed.mints.every((mint) => mints.includes(mint)) || (listed.binStep !== null && listed.binStep !== lbPair.binStep))) {
    throw new DexError("UPSTREAM", "This Meteora pool on chain no longer matches SoFinance's pool list, so nothing was built.");
  }
  if (options.requireListed && lbPair.status !== 0) throw new DexError("UNSUPPORTED", "This Meteora pool is disabled by Meteora right now.");
  const [mintX, mintY] = await deps.connection.getMultipleAccountsInfo([new PublicKey(lbPair.tokenXMint), new PublicKey(lbPair.tokenYMint)], "confirmed");
  const usable = assertMeteoraPoolMintsUsable(lbPair, mintX ?? null, mintY ?? null);
  return { poolId, lbPair, ...usable, slot: context.slot };
}

/** The shared presets on this pool's bin grid, as bin ids (inclusive). The same list `meteoraRequestRange` resolves against. */
export function meteoraOpenPresets(pool: MeteoraPoolState): OpenRangePreset[] {
  const { activeId, binStep } = pool.lbPair;
  return meteoraPresetRanges({
    tickCurrent: activeId * binStep, sqrtPriceX64: binTickSqrtPriceX64(activeId, binStep),
    decimalsA: pool.decimalsX, decimalsB: pool.decimalsY, tickSpacing: binStep,
  }).map((preset) => {
    const lowerUnit = preset.tickLower / binStep, upperUnit = preset.tickUpper / binStep - 1;
    return { id: preset.id, lowerUnit, upperUnit, units: upperUnit - lowerUnit + 1, priceLower: preset.priceLower, priceUpper: preset.priceUpper };
  });
}

/** Bin range of a request: a shared preset on this pool's bin grid, or raw bins. */
export function meteoraRequestRange(request: OpenRequest, pool: MeteoraPoolState): { lowerBinId: number; upperBinId: number } {
  const { range } = request;
  if (range.kind === "units") {
    if (!Number.isInteger(range.lower) || !Number.isInteger(range.upper) || range.upper < range.lower) {
      throw new DexError("INVALID_REQUEST", "The range must be whole bins with the upper bin at or above the lower bin.");
    }
    return { lowerBinId: range.lower, upperBinId: range.upper };
  }
  const preset = meteoraOpenPresets(pool).find((item) => item.id === range.presetId);
  if (!preset) throw new DexError("RANGE_UNSUPPORTED", `The "${range.presetId}" range is not offered for this pool.`);
  return { lowerBinId: preset.lowerUnit, upperBinId: preset.upperUnit };
}

/** Range rules shared by quote and every step: ≤70 bins, existing bin arrays, bitmap extension when needed. */
async function checkMeteoraOpenRange(connection: Connection, pool: MeteoraPoolState, lowerBinId: number, upperBinId: number) {
  const width = upperBinId - lowerBinId + 1;
  if (width > MAX_OPEN_BINS) {
    throw new DexError("RANGE_UNSUPPORTED", `This range spans ${width} bins, but one Meteora position holds at most ${MAX_OPEN_BINS}, so it's not available to open yet. Pick a narrower range.`);
  }
  const accounts = await readMeteoraOpenAccounts(connection, pool.poolId, lowerBinId, upperBinId);
  if (accounts.missingBinArrayIndexes.length) {
    throw new DexError("NEEDS_NEW_SHARED_ACCOUNT", "This range needs a shared Meteora account (a bin array) that doesn't exist yet. Creating it costs SOL you would not get back, so SoFinance doesn't open it. Pick a range closer to the current price.");
  }
  if (accounts.needsBitmapExtension && !accounts.bitmapExtension) {
    throw new DexError("NEEDS_NEW_SHARED_ACCOUNT", "This range is far from the pool's starting price and needs the pool's bitmap extension account, which doesn't exist yet. Creating it costs SOL you would not get back, so SoFinance doesn't open it.");
  }
  return { width, bitmapExtension: accounts.needsBitmapExtension ? accounts.bitmapExtension : null };
}

/** Everything quote and both steps share; throws a DexError when the open cannot proceed. */
export async function planMeteoraOpen(
  deps: MeteoraOpenDeps, request: OpenRequest, pool: MeteoraPoolState, range: { lowerBinId: number; upperBinId: number },
  op: "open" | "add" = "open",
): Promise<MeteoraOpenPlan> {
  publicKey(request.owner, "wallet");
  const twoTokens = meteoraTwoTokenPool(pool);
  assertDepositInput(request.input, request.slippageBps, twoTokens, {
    unsupportedToken: "This token can't be used to open this Meteora position. Use SOL, USDC, USDT or one of the pool's two tokens.",
    slippageSubject: "Meteora opens",
  });
  const { width, bitmapExtension } = await checkMeteoraOpenRange(deps.connection, pool, range.lowerBinId, range.upperBinId);
  const rent = await fetchMeteoraPositionRent(deps.connection, width);
  const amount = BigInt(request.input.amountRaw);
  const split = meteoraSpotSplit(amount, pool.lbPair.activeId, range.lowerBinId, range.upperBinId);
  // A charging policy with no fee wallet throws MISCONFIGURED (and reports to Sentry) before anything is built: there is
  // no silent 0 fee. Tests / local setups that want no fee pass an explicit "none" policy (`createMeteoraDlmmAdapter({ feePolicy })`).
  // Open and add share one rule shape (swap-input-bps on the swapped part only); each reads its own policy entry.
  const { sides, legBps, platformFeeRaw } = planDepositFee({
    dexId: meteoraDlmmDescriptor.id, op, fees: deps.fees, feeConfig: deps.feeConfig, inputToken: request.input.token,
    split: [{ side: "x", mint: pool.lbPair.tokenXMint, spend: split.x }, { side: "y", mint: pool.lbPair.tokenYMint, spend: split.y }],
  });
  return {
    pool, ...range, width, bitmapExtension, positionRentLamports: rent.lamports, amount, inputMint: request.input.token,
    inputProgram: inputProgramFor(twoTokens, request.input.token), sides, legBps, platformFeeRaw,
  };
}


/** The wallet's token-X / token-Y accounts (as A / B), with Meteora's off-curve choice. */
export const meteoraPoolTokenAtas = (pool: MeteoraPoolState, owner: PublicKey) => poolTokenAtas(meteoraTwoTokenPool(pool), owner, METEORA_OWNER_OFF_CURVE);

type MeteoraOpenRent = { positionLamports: bigint; tokenAccounts: NewTokenAccount[]; tokenAccountLamports: bigint; totalLamports: bigint };

export async function meteoraOpenRent(connection: Connection, plan: MeteoraOpenPlan, exists: PoolTokenAtasExist): Promise<MeteoraOpenRent> {
  const tokenAccounts = await missingPoolTokenAccountRents(connection, meteoraTwoTokenPool(plan.pool), exists);
  const tokenAccountLamports = sumRent(tokenAccounts);
  return { positionLamports: plan.positionRentLamports, tokenAccounts, tokenAccountLamports, totalLamports: plan.positionRentLamports + tokenAccountLamports };
}

/** Whether `owner` already holds the pool's two token accounts (the quote has no position key yet). */
export const ownerMeteoraTokenAccountsExist = (connection: Connection, pool: MeteoraPoolState, owner: string) =>
  ownerPoolTokenAccountsExist(connection, meteoraTwoTokenPool(pool), owner, METEORA_OWNER_OFF_CURVE);

/** The wallet, its pool-token and input accounts, and the position account (a fresh keypair, not a PDA). */
export const readWallet = (connection: Connection, plan: MeteoraOpenPlan, owner: string, position: string): Promise<OpenWalletState> =>
  readOpenWallet(connection, meteoraTwoTokenPool(plan.pool), plan, owner, new PublicKey(position), METEORA_OWNER_OFF_CURVE);

function setupInstructions(plan: MeteoraOpenPlan, state: OpenWalletState, owner: string, position: string, units: number) {
  const wallet = new PublicKey(owner);
  return [
    cuLimit(units),
    ...createMissingPoolAtas(wallet, meteoraTwoTokenPool(plan.pool), state),
    meteoraInitializePositionInstruction({
      payer: wallet, position: new PublicKey(position), lbPair: new PublicKey(plan.pool.poolId), owner: wallet,
      lowerBinId: plan.lowerBinId, width: plan.width,
    }),
  ];
}

function addInstruction(plan: MeteoraOpenPlan, state: OpenWalletState, owner: string, position: string, amountX: bigint, amountY: bigint) {
  const { lbPair } = plan.pool;
  return meteoraAddLiquidityByStrategy2Instruction({
    position: new PublicKey(position), lbPair: new PublicKey(plan.pool.poolId), sender: new PublicKey(owner),
    userTokenX: state.ataA, userTokenY: state.ataB, reserveX: new PublicKey(lbPair.reserveX), reserveY: new PublicKey(lbPair.reserveY),
    tokenXMint: new PublicKey(lbPair.tokenXMint), tokenYMint: new PublicKey(lbPair.tokenYMint),
    tokenXProgram: new PublicKey(plan.pool.tokenProgramX), tokenYProgram: new PublicKey(plan.pool.tokenProgramY),
    amountX, amountY, activeId: lbPair.activeId, maxActiveBinSlippage: meteoraMaxActiveBinSlippage(SLIPPAGE_BPS, lbPair.binStep),
    minBinId: plan.lowerBinId, maxBinId: plan.upperBinId, ...(plan.bitmapExtension ? { bitmapExtension: plan.bitmapExtension } : {}),
  });
}

/**
 * Assembles 2/2 (and add / compound, after `prefix`) with the shared route retry; Meteora's part is
 * add_liquidity_by_strategy2 (Spot). `state.inputBalance` is the wSOL held before a native-SOL deposit.
 */
export async function compileDeposit(deps: MeteoraOpenDeps, plan: MeteoraOpenPlan, state: OpenWalletState, owner: string, position: string, blockhash: string, compactAtas: boolean,
  prefix: TransactionInstruction[] = []) {
  const built = await compileSwapDeposit({
    connection: deps.connection, assertFeeRule: meteoraFeeRule(deps), plan, owner, blockhash, compactAtas, inputBefore: state.inputBalance, prefix,
    deposit: (amountOf) => ({ instruction: addInstruction(plan, state, owner, position, amountOf("x"), amountOf("y")) }),
  });
  return { instructions: built.instructions, tables: built.tables, transaction: built.transaction };
}

/** Every Meteora transaction: no instruction touching the fee wallet, no bare SOL transfer. */
const meteoraFeeRule = (deps: Pick<MeteoraOpenDeps, "feeConfig">) => (instructions: TransactionInstruction[]) => assertMeteoraFeeRule(instructions, deps.feeConfig());

type MeteoraSetupBuilt = BuiltStep & { rent: MeteoraOpenRent };

/** 1/2 (Meteora's setup strategy): the wallet's own ATAs + initialize_position on a fresh position keypair. */
export async function buildMeteoraSetup(deps: MeteoraOpenDeps, plan: MeteoraOpenPlan, owner: string, position: string): Promise<MeteoraSetupBuilt> {
  const { connection } = deps;
  return buildSolanaOpenSetup({
    connection,
    assertFeeRule: meteoraFeeRule(deps),
    position: new PublicKey(position),
    readWallet: () => readWallet(connection, plan, owner, position),
    rent: (state) => meteoraOpenRent(connection, plan, state),
    sharedStorageLamports: () => null,
    draftDeposit: (state, blockhash) => compileDeposit(deps, plan, state, owner, position, blockhash, false),
    setupInstructions: (state, units) => setupInstructions(plan, state, owner, position, units),
    assertCreated: (account) => {
      const after = accountData(account);
      if (!after || account?.owner !== METEORA_DLMM_PROGRAM_ID || !isMeteoraPositionAccount(after)) {
        throw new DexError("UPSTREAM", "The setup simulation did not create the Meteora position account, so nothing was sent.");
      }
      const created = decodeMeteoraPosition(after);
      if (created.owner !== owner || created.lbPair !== plan.pool.poolId || created.lowerBinId !== plan.lowerBinId || created.upperBinId !== plan.upperBinId) {
        throw new DexError("UPSTREAM", "The simulated position does not match your wallet, pool or range, so nothing was sent.");
      }
    },
  }, plan, owner);
}

/** Reads the position 1/2 created: a Meteora position owned by `owner` in `poolId`, still empty. */
export function assertEmptyOwnedPosition(info: AccountInfo<Buffer> | null, owner: string | null, poolId: string | null): MeteoraPosition {
  if (!info || info.owner.toBase58() !== METEORA_DLMM_PROGRAM_ID || !isMeteoraPositionAccount(info.data)) {
    throw new DexError("POSITION_NOT_FOUND", "The Meteora position account was not found on chain. If you just ran step 1 of 2, wait a few seconds for it to confirm and try again.");
  }
  const position = decodeMeteoraPosition(info.data);
  if ((owner !== null && position.owner !== owner) || (poolId !== null && position.lbPair !== poolId)) {
    throw new DexError("POSITION_NOT_FOUND", "That Meteora position belongs to another wallet or pool.");
  }
  if (meteoraPositionLiquidity(position) !== 0n) throw new DexError("INVALID_REQUEST", "That Meteora position already holds liquidity, so it is not a half-finished open.");
  return position;
}

/** 2/2: swap legs + add_liquidity_by_strategy2 into the position 1/2 created, simulated against it. */
export async function buildMeteoraDeposit(deps: MeteoraOpenDeps, plan: MeteoraOpenPlan, owner: string, position: string): Promise<BuiltStep> {
  const { connection } = deps;
  const state = await readWallet(connection, plan, owner, position);
  assertEmptyOwnedPosition(state.positionInfo, owner, plan.pool.poolId);
  const allowance = await assertDepositStepFunds(connection, plan, state);
  const wallet = new PublicKey(owner);
  const latest = await connection.getLatestBlockhash("confirmed");
  const built = await compileDeposit(deps, plan, state, owner, position, latest.blockhash, true);
  const positionKey = new PublicKey(position);
  const sim = await simulate(connection, built.transaction, [positionKey, wallet, state.inputAta], state.slot, "deposit", "meteora-dlmm");
  const after = accountData(sim.accounts?.[0]);
  if (!after || !isMeteoraPositionAccount(after) || meteoraPositionLiquidity(decodeMeteoraPosition(after)) <= 0n) {
    throw new DexError("UPSTREAM", "The deposit simulation added no liquidity to the position, so nothing was sent.");
  }
  assertSimulatedDepositSpend(plan, state, sim, allowance, "deposit");
  const transaction = finishAtMeasuredUnits({ built, unitsConsumed: sim.unitsConsumed, wallet, blockhash: latest.blockhash, assertFeeRule: meteoraFeeRule(deps) });
  return { transaction: encode(transaction), lastValidBlockHeight: latest.lastValidBlockHeight };
}

/**
 * Recovery: close an empty position (2/2 failed or was abandoned) with close_position2. Only the requesting wallet's own
 * position, only when it holds no liquidity, and the rent goes back to that wallet (sender = rent receiver = owner).
 */
export async function buildMeteoraCloseRefund(deps: Pick<MeteoraOpenDeps, "connection" | "feeConfig">, position: string, owner: string): Promise<BuiltStep & { owner: string; refundLamports: bigint }> {
  const { connection } = deps;
  const positionKey = publicKey(position, "position");
  const wallet = publicKey(owner, "wallet");
  const { context, value: [info] } = await connection.getMultipleAccountsInfoAndContext([positionKey], "confirmed");
  // The adapter checks ownership itself (not only the route): MCP and other callers reach prepareRecovery directly.
  const decoded = assertEmptyOwnedPosition(info ?? null, wallet.toBase58(), null);
  if (decoded.owner !== wallet.toBase58()) throw new DexError("POSITION_NOT_FOUND", "That Meteora position belongs to another wallet.");
  const built = await buildRefundingClose({
    connection, wallet, position: positionKey, slot: context.slot,
    closeInstruction: meteoraClosePosition2Instruction({ position: positionKey, sender: wallet, rentReceiver: wallet }),
    assertFeeRule: (instructions) => assertMeteoraFeeRule(instructions, deps.feeConfig()),
  });
  return { ...built, owner: decoded.owner };
}
