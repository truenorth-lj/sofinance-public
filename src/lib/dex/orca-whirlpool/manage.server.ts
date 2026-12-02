import "@/lib/engine-host";
import "server-only";

import { createAssociatedTokenAccountIdempotentInstruction, TOKEN_2022_PROGRAM_ID, unpackAccount } from "@solana/spl-token";
import { PublicKey, type TransactionInstruction } from "@solana/web3.js";
import {
  orcaClosePositionWithTokenExtensionsInstruction, orcaCollectFeesV2Instruction, orcaDecreaseLiquidityV2Instruction, orcaUpdateFeesAndRewardsInstruction,
  type OrcaModifyLiquidityAccounts,
} from "@sofinance/engine/protocols/orca/instructions";
import { decodeOrcaPosition, isOrcaPositionAccount, orcaAmountsForLiquidity } from "@sofinance/engine/protocols/orca/position";
import { SLIPPAGE_BPS } from "@sofinance/engine/ids";
import { feeSwapLeg } from "@sofinance/engine/swap/leg";
import { swapRouteInstructions } from "@sofinance/engine/swap/instructions";
import type { BuildRoute } from "@sofinance/engine/swap/jupiter";
import { JUPITER_ROUTE_ATTEMPTS, isTxOversizeError } from "@sofinance/engine/jupiter-route-retry";
import { withSwapLegSimulationRetry } from "../swap-sim-retry";
import { assertOpenTransactionSize, compactAtaInstructions, compileCompactOpenTransaction, openLookupTableReader } from "@sofinance/engine/open-transaction";
import { ATOMIC_COMPUTE_UNIT_LIMIT, measuredComputeUnitLimit } from "@sofinance/engine/transaction-limits";
import type { DexDepositInput, WithdrawRequest } from "../adapter";
import { DexError, DexUnsupportedError } from "../errors";
import { assertFeeWalletConfigured } from "../fee-wallet.server";
import {
  SIGNATURE_LAMPORTS, accountData, assertSwapOnlyFeeRule, compileV0, cuLimit, depositIntermediateRentAllowance, encode, simulate, sol, sumRent, tokenAccount,
  type BuiltStep, type NewTokenAccount,
} from "../solana-step.server";
import { feeRuleBps } from "../types";
import { orcaWhirlpoolDescriptor } from "./descriptor";
import {
  assertInputBalance, checkOrcaTickArrays, compileOrcaDeposit, missingOrcaPoolTokenAccounts, orcaDepositSplit, orcaIncreaseFor, orcaModifyAccounts,
  planOrcaDeposit, poolTokenAccounts, readOrcaPool, readOrcaWallet, readOwnedOrcaPosition, type OrcaOpenDeps, type OrcaPoolState,
} from "./open.server";

/**
 * Orca Whirlpool add / withdraw / claim / compound behind the shared DEX contract. One wallet step each.
 *   add       Jupiter legs for the part of the input that is not a pool token (the descriptor's `add` rule, inside the
 *             Jupiter swap), then `increase_liquidity_v2` over the position's own range. Listed pools only.
 *   withdraw  partial: `decrease_liquidity_v2` for the share (fees stay in the position).
 *             full:    update fees + decrease 100% + `collect_fees_v2` + `close_position_with_token_extensions` (the rent of
 *             the position, its NFT mint and NFT account comes back to the owner). Pool tokens only, no fee.
 *   claim     `update_fees_and_rewards` + `collect_fees_v2` (no fee).
 *   compound  claim, then (when the claimed fees are lopsided for the range) one Jupiter leg that swaps the excess side
 *             into the other (the descriptor's `compound` rule, inside the swap), then `increase_liquidity_v2` capped at
 *             exactly the claimed amounts, one transaction. The simulation must show none of the wallet's own pool
 *             tokens spent. Listed pools only.
 * Every op reads the position fresh: the owner's associated NFT account must hold its NFT (`readOwnedOrcaPosition`),
 * else POSITION_NOT_FOUND before anything is built. The pool mints pass `assertPoolMintUsable` (via readOrcaPool). No
 * tick array is ever created. Every transaction runs `assertSwapOnlyFeeRule` and is simulated before it is returned.
 * Nothing here signs or sends.
 */

const BPS = 10_000n;
/** Skip the compound swap when the lopsided part is under this share of the claimed value (it would cost more than it adds). */
const COMPOUND_MIN_SWAP_BPS = 100n;

async function ownedContext(deps: OrcaOpenDeps, positionMint: string, owner: string, requireListed: boolean) {
  const owned = await readOwnedOrcaPosition(deps.connection, positionMint, owner);
  const pool = await readOrcaPool(deps, owned.position.whirlpool, { requireListed });
  const wallet = new PublicKey(owner);
  const atas = poolTokenAccounts(pool, wallet);
  const [infoA, infoB] = await deps.connection.getMultipleAccountsInfo([atas.ataA, atas.ataB], "confirmed");
  const a = tokenAccount(infoA ?? null, atas.ataA, wallet, pool.whirlpool.tokenMintA, pool.tokenProgramA);
  const b = tokenAccount(infoB ?? null, atas.ataB, wallet, pool.whirlpool.tokenMintB, pool.tokenProgramB);
  const range = { tickLower: owned.position.tickLowerIndex, tickUpper: owned.position.tickUpperIndex };
  const arrays = await checkOrcaTickArrays(deps.connection, pool, range.tickLower, range.tickUpper);
  const accounts = orcaModifyAccounts(pool, wallet, new PublicKey(positionMint), owned.positionTokenAccount, arrays, atas);
  return { owned, pool, wallet, atas, range, arrays, accounts, balances: { a: a.amount, b: b.amount }, exists: { ataAExists: a.exists, ataBExists: b.exists } };
}

type Ctx = Awaited<ReturnType<typeof ownedContext>>;

function createMissingAtas(ctx: Ctx): TransactionInstruction[] {
  const { pool, wallet, atas, exists } = ctx;
  return [
    ...(exists.ataAExists ? [] : [createAssociatedTokenAccountIdempotentInstruction(wallet, atas.ataA, wallet, new PublicKey(pool.whirlpool.tokenMintA), new PublicKey(pool.tokenProgramA))]),
    ...(exists.ataBExists ? [] : [createAssociatedTokenAccountIdempotentInstruction(wallet, atas.ataB, wallet, new PublicKey(pool.whirlpool.tokenMintB), new PublicKey(pool.tokenProgramB))]),
  ];
}

/** collect_fees_v2 takes the modify-liquidity accounts minus the tick arrays (the builder ignores those fields). */
const collectAccounts = (accounts: OrcaModifyLiquidityAccounts) => accounts;

const updateFees = (ctx: Ctx) => orcaUpdateFeesAndRewardsInstruction({ whirlpool: ctx.accounts.whirlpool, position: ctx.accounts.position, ...ctx.arrays });

/** update_fees_and_rewards needs liquidity; an empty position's fees are already in fee_owed. */
const claimInstructions = (ctx: Ctx) => [...(ctx.owned.position.liquidity > 0n ? [updateFees(ctx)] : []), orcaCollectFeesV2Instruction(collectAccounts(ctx.accounts))];

function amountOf(ctx: Ctx, data: Buffer | null, side: "a" | "b") {
  if (!data) return 0n;
  const address = side === "a" ? ctx.atas.ataA : ctx.atas.ataB;
  const program = new PublicKey(side === "a" ? ctx.pool.tokenProgramA : ctx.pool.tokenProgramB);
  return unpackAccount(address, { data, owner: program, lamports: 0, executable: false }, program).amount;
}

async function finishSimple(deps: OrcaOpenDeps, ctx: Ctx, body: TransactionInstruction[], what: string, extraLamports: bigint) {
  const { connection } = deps;
  const latest = await connection.getLatestBlockhash("confirmed");
  const instructions = (units: number) => [cuLimit(units), ...createMissingAtas(ctx), ...body];
  assertSwapOnlyFeeRule(instructions(ATOMIC_COMPUTE_UNIT_LIMIT), deps.feeConfig());
  const walletInfo = await connection.getAccountInfo(ctx.wallet, "confirmed");
  const sim = await simulate(connection, compileV0(ctx.wallet, latest.blockhash, instructions(ATOMIC_COMPUTE_UNIT_LIMIT)), [ctx.owned.positionAddress, ctx.wallet, ctx.atas.ataA, ctx.atas.ataB], ctx.owned.slot, what);
  const lamportsAfter = BigInt(sim.accounts?.[1]?.lamports ?? 0);
  const solDebit = BigInt(walletInfo?.lamports ?? 0) - lamportsAfter;
  if (solDebit > extraLamports + SIGNATURE_LAMPORTS) throw new DexError("UPSTREAM", `The ${what} simulation spends more SOL than the rent and fees shown, so nothing was sent.`);
  if (amountOf(ctx, accountData(sim.accounts?.[2]), "a") < ctx.balances.a || amountOf(ctx, accountData(sim.accounts?.[3]), "b") < ctx.balances.b) {
    throw new DexError("UPSTREAM", `The ${what} simulation takes pool tokens out of your wallet, so nothing was sent.`);
  }
  const transaction = compileV0(ctx.wallet, latest.blockhash, instructions(measuredComputeUnitLimit(sim.unitsConsumed ?? 0)));
  assertOpenTransactionSize(transaction);
  return { transaction: encode(transaction), lastValidBlockHeight: latest.lastValidBlockHeight, sim, lamportsAfter, walletLamports: BigInt(walletInfo?.lamports ?? 0) };
}

export type OrcaWithdrawBuilt = BuiltStep & { full: boolean; bps: number; rentRefundLamports: bigint; createdTokenAccounts: NewTokenAccount[] };

export async function buildOrcaWithdraw(deps: OrcaOpenDeps, positionMint: string, owner: string, request: WithdrawRequest): Promise<OrcaWithdrawBuilt> {
  if (request.output !== "pool-tokens") throw new DexUnsupportedError("Orca withdrawals pay out the pool's two tokens only.");
  if (!(request.fraction > 0 && request.fraction <= 1)) throw new DexError("INVALID_REQUEST", "The withdraw share must be above 0 and at most 100%.");
  const ctx = await ownedContext(deps, positionMint, owner, false);
  const { position } = ctx.owned;
  if (position.liquidity === 0n && request.fraction < 1) throw new DexError("INVALID_REQUEST", "This Orca position holds no liquidity to withdraw.");
  const bps = Math.round(request.fraction * 10_000);
  const full = bps >= 10_000;
  const liquidity = full ? position.liquidity : (position.liquidity * BigInt(bps)) / BPS;
  if (!full && liquidity <= 0n) throw new DexError("INVALID_REQUEST", "That share is too small to withdraw anything. Pick a larger share.");
  const estimate = orcaAmountsForLiquidity(liquidity, ctx.pool.whirlpool.sqrtPriceX64, ctx.range.tickLower, ctx.range.tickUpper);
  const min = (amount: bigint) => (amount * (BPS - BigInt(SLIPPAGE_BPS))) / BPS;
  const decrease = liquidity > 0n ? [orcaDecreaseLiquidityV2Instruction(ctx.accounts, { liquidity, tokenMinA: min(estimate.amountA), tokenMinB: min(estimate.amountB) })] : [];
  const created = await missingOrcaPoolTokenAccounts(deps.connection, ctx.pool, ctx.exists);
  const createdRent = sumRent(created);
  const body = full
    ? [...(position.liquidity > 0n ? [updateFees(ctx)] : []), ...decrease, orcaCollectFeesV2Instruction(collectAccounts(ctx.accounts)),
      orcaClosePositionWithTokenExtensionsInstruction({ positionAuthority: ctx.wallet, receiver: ctx.wallet, positionMint: new PublicKey(positionMint) })]
    : decrease;
  if (full && !ctx.owned.nftProgram.equals(TOKEN_2022_PROGRAM_ID)) {
    throw new DexError("UNSUPPORTED", "This Orca position was opened elsewhere with an older NFT type; withdraw part of it here, or close it on Orca.");
  }
  const built = await finishSimple(deps, ctx, body, "withdraw", createdRent);
  if (full) {
    const closed = built.sim.accounts?.[0];
    if (closed && closed.lamports > 0) throw new DexError("UPSTREAM", "The withdraw simulation did not close the position, so nothing was sent.");
  }
  const rentRefundLamports = full ? built.lamportsAfter + createdRent + SIGNATURE_LAMPORTS - built.walletLamports : 0n;
  return { transaction: built.transaction, lastValidBlockHeight: built.lastValidBlockHeight, full, bps: full ? 10_000 : bps, rentRefundLamports: rentRefundLamports > 0n ? rentRefundLamports : 0n, createdTokenAccounts: created };
}

export async function buildOrcaClaim(deps: OrcaOpenDeps, positionMint: string, owner: string): Promise<BuiltStep & { createdTokenAccounts: NewTokenAccount[] }> {
  const ctx = await ownedContext(deps, positionMint, owner, false);
  const created = await missingOrcaPoolTokenAccounts(deps.connection, ctx.pool, ctx.exists);
  const built = await finishSimple(deps, ctx, claimInstructions(ctx), "claim", sumRent(created));
  return { transaction: built.transaction, lastValidBlockHeight: built.lastValidBlockHeight, createdTokenAccounts: created };
}

export async function buildOrcaAdd(deps: OrcaOpenDeps, positionMint: string, owner: string, input: DexDepositInput): Promise<BuiltStep & { createdTokenAccounts: NewTokenAccount[] }> {
  const ctx = await ownedContext(deps, positionMint, owner, true);
  const plan = await planOrcaDeposit(deps, { owner, input, slippageBps: SLIPPAGE_BPS }, ctx.pool, ctx.range, "add");
  const state = await readOrcaWallet(deps.connection, plan, owner, positionMint);
  assertInputBalance(plan, state);
  const created = await missingOrcaPoolTokenAccounts(deps.connection, ctx.pool, ctx.exists);
  const allowance = await depositIntermediateRentAllowance(deps.connection) + sumRent(created);
  if (state.walletLamports < allowance + SIGNATURE_LAMPORTS) {
    throw new DexError("INSUFFICIENT_FUNDS", `Not enough SOL to add: add about ${sol(allowance + SIGNATURE_LAMPORTS - state.walletLamports)} SOL for token accounts and network fees.`);
  }
  const latest = await deps.connection.getLatestBlockhash("confirmed");
  // A swap leg that fails in simulation gets one fresh quote (without the failing AMM when the logs name it).
  const { built: { withAtas, compile }, sim } = await withSwapLegSimulationRetry({
    dex: "orca-whirlpool", op: "add",
    build: async (excludeDexes) => {
      const built = await compileOrcaDeposit(deps, plan, owner, ctx.accounts, latest.blockhash, true, excludeDexes);
      // The deposit's own ATA creates go first (increase needs both pool accounts even when one side is empty).
      const ixs = [built.instructions[0]!, ...createMissingAtas(ctx), ...built.instructions.slice(1)];
      const compileWith = (instructions: TransactionInstruction[]) => compileCompactOpenTransaction({ payerKey: ctx.wallet, recentBlockhash: latest.blockhash, instructions }, built.tables).transaction;
      return { built: { withAtas: ixs, compile: compileWith }, programIds: ixs.map((ix) => ix.programId.toBase58()) };
    },
    simulate: (next) => simulate(deps.connection, next.compile(next.withAtas), [ctx.owned.positionAddress, ctx.wallet, state.inputAta], ctx.owned.slot, "add"),
  });
  const after = accountData(sim.accounts?.[0]);
  if (!after || !isOrcaPositionAccount(after) || decodeOrcaPosition(after).liquidity <= ctx.owned.position.liquidity) {
    throw new DexError("UPSTREAM", "The add simulation added no liquidity to the position, so nothing was sent.");
  }
  if (state.walletLamports - BigInt(sim.accounts?.[1]?.lamports ?? 0) > allowance) throw new DexError("UPSTREAM", "The add simulation spends more SOL than allowed, so nothing was sent.");
  const inputAfter = accountData(sim.accounts?.[2]);
  const inputProgram = new PublicKey(plan.inputProgram);
  const remaining = inputAfter ? unpackAccount(state.inputAta, { data: inputAfter, owner: inputProgram, lamports: 0, executable: false }, inputProgram).amount : 0n;
  if (state.inputBalance - remaining > plan.amount) throw new DexError("UPSTREAM", "The add simulation spends more of your token than requested, so nothing was sent.");
  const final = withAtas.map((ix, index) => (index === 0 ? cuLimit(measuredComputeUnitLimit(sim.unitsConsumed ?? 0)) : ix));
  assertSwapOnlyFeeRule(final, deps.feeConfig());
  const transaction = compile(final);
  assertOpenTransactionSize(transaction);
  return { transaction: encode(transaction), lastValidBlockHeight: latest.lastValidBlockHeight, createdTokenAccounts: created };
}

/** Which side to swap so the claimed fees match the range's mix at the pool price (null = close enough, no swap). */
export function orcaCompoundSwap(pool: OrcaPoolState, range: { tickLower: number; tickUpper: number }, feeA: bigint, feeB: bigint): { from: "a" | "b"; amount: bigint } | null {
  const { sqrtPriceX64 } = pool.whirlpool;
  const valueA = (feeA * sqrtPriceX64 * sqrtPriceX64) >> 128n;
  const total = valueA + feeB;
  if (total === 0n) return null;
  const target = orcaDepositSplit(total, pool, range.tickLower, range.tickUpper); // in B-value units
  const minSwap = (total * COMPOUND_MIN_SWAP_BPS) / BPS;
  if (valueA > target.a) {
    const excessValue = valueA - target.a;
    if (excessValue < minSwap) return null;
    const amount = (excessValue << 128n) / (sqrtPriceX64 * sqrtPriceX64);
    return amount > 0n ? { from: "a", amount: amount > feeA ? feeA : amount } : null;
  }
  const excessB = feeB - target.b;
  if (excessB < minSwap || excessB <= 0n) return null;
  return { from: "b", amount: excessB };
}

export type OrcaCompoundBuilt = BuiltStep & { feeA: bigint; feeB: bigint; swap: { from: "a" | "b"; amount: bigint } | null; platformFeeRaw: bigint; createdTokenAccounts: NewTokenAccount[];
  /** Wallet SOL read while preparing (before this transaction), for Compound all's fee-payer budget. */
  walletLamports: bigint;
};

export async function buildOrcaCompound(deps: OrcaOpenDeps, positionMint: string, owner: string): Promise<OrcaCompoundBuilt> {
  const ctx = await ownedContext(deps, positionMint, owner, true);
  if (ctx.owned.position.liquidity === 0n) throw new DexError("INVALID_REQUEST", "This Orca position holds no liquidity, so there is nothing to compound into.");
  const created = await missingOrcaPoolTokenAccounts(deps.connection, ctx.pool, ctx.exists);
  const createdRent = sumRent(created);
  const { connection } = deps;
  const latest = await connection.getLatestBlockhash("confirmed");
  // 1. What the claim pays out, from a simulation of the claim alone at the same state.
  const claimOnly = [cuLimit(ATOMIC_COMPUTE_UNIT_LIMIT), ...createMissingAtas(ctx), ...claimInstructions(ctx)];
  const claimSim = await simulate(connection, compileV0(ctx.wallet, latest.blockhash, claimOnly), [ctx.atas.ataA, ctx.atas.ataB], ctx.owned.slot, "fee claim");
  const feeA = amountOf(ctx, accountData(claimSim.accounts?.[0]), "a") - ctx.balances.a;
  const feeB = amountOf(ctx, accountData(claimSim.accounts?.[1]), "b") - ctx.balances.b;
  if (feeA <= 0n && feeB <= 0n) throw new DexError("INVALID_REQUEST", "This Orca position has no fees to compound yet.");
  // 2. Rebalance the lopsided side (fee rule `compound`, inside the Jupiter swap), then deposit at most what was claimed.
  const swap = orcaCompoundSwap(ctx.pool, ctx.range, feeA, feeB);
  const legBps = feeRuleBps(deps.fees.policy.compound);
  assertFeeWalletConfigured({ dexId: orcaWhirlpoolDescriptor.id, op: "compound", charges: !!swap && legBps > 0, feeWallet: deps.feeConfig().wallet?.toBase58() ?? null });
  const mints = { a: ctx.pool.whirlpool.tokenMintA, b: ctx.pool.whirlpool.tokenMintB };
  const lookupTables = openLookupTableReader(connection);
  let compiled: { instructions: TransactionInstruction[]; tables: Awaited<ReturnType<typeof lookupTables>> } | null = null;
  let lastError: unknown;
  for (const constraints of swap ? JUPITER_ROUTE_ATTEMPTS : JUPITER_ROUTE_ATTEMPTS.slice(0, 1)) {
    let route: BuildRoute | null = null;
    let availA = feeA, availB = feeB;
    if (swap) {
      const leg = await feeSwapLeg({ wallet: owner, inputMint: mints[swap.from], outputMint: mints[swap.from === "a" ? "b" : "a"], spend: swap.amount, feeBps: legBps, inputFee: legBps > 0, build: true, constraints });
      route = leg.route as BuildRoute;
      if (swap.from === "a") { availA -= swap.amount; availB += leg.minOut; } else { availB -= swap.amount; availA += leg.minOut; }
    }
    const increase = orcaIncreaseFor({ pool: ctx.pool, ...ctx.range }, ctx.accounts, availA, availB);
    const body = [...createMissingAtas(ctx), ...claimInstructions(ctx), ...(route ? swapRouteInstructions([route], ctx.wallet) : []), increase.instruction];
    const instructions = await compactAtaInstructions(connection, [cuLimit(ATOMIC_COMPUTE_UNIT_LIMIT), ...body]);
    assertSwapOnlyFeeRule(instructions, deps.feeConfig());
    const tables = await lookupTables(route ? Object.keys(route.addressesByLookupTableAddress ?? {}).map((key) => new PublicKey(key)) : []);
    try {
      assertOpenTransactionSize(compileCompactOpenTransaction({ payerKey: ctx.wallet, recentBlockhash: latest.blockhash, instructions }, tables).transaction);
      compiled = { instructions, tables };
      break;
    } catch (error) {
      lastError = error;
      if (!isTxOversizeError(error) || !route) throw error;
    }
  }
  if (!compiled) throw lastError;
  const compile = (instructions: TransactionInstruction[]) => compileCompactOpenTransaction({ payerKey: ctx.wallet, recentBlockhash: latest.blockhash, instructions }, compiled!.tables).transaction;
  const walletInfo = await connection.getAccountInfo(ctx.wallet, "confirmed");
  const sim = await simulate(connection, compile(compiled.instructions), [ctx.owned.positionAddress, ctx.wallet, ctx.atas.ataA, ctx.atas.ataB], ctx.owned.slot, "compound");
  const after = accountData(sim.accounts?.[0]);
  if (!after || !isOrcaPositionAccount(after) || decodeOrcaPosition(after).liquidity <= ctx.owned.position.liquidity) {
    throw new DexError("UPSTREAM", "The compound simulation added no liquidity to the position, so nothing was sent.");
  }
  if (amountOf(ctx, accountData(sim.accounts?.[2]), "a") < ctx.balances.a || amountOf(ctx, accountData(sim.accounts?.[3]), "b") < ctx.balances.b) {
    throw new DexError("UPSTREAM", "The compound simulation spends pool tokens you already held, not only the claimed fees, so nothing was sent.");
  }
  const allowance = (await depositIntermediateRentAllowance(connection)) + createdRent;
  if (BigInt(walletInfo?.lamports ?? 0) - BigInt(sim.accounts?.[1]?.lamports ?? 0) > allowance) throw new DexError("UPSTREAM", "The compound simulation spends more SOL than allowed, so nothing was sent.");
  const final = compiled.instructions.map((ix, index) => (index === 0 ? cuLimit(measuredComputeUnitLimit(sim.unitsConsumed ?? 0)) : ix));
  assertSwapOnlyFeeRule(final, deps.feeConfig());
  const transaction = compile(final);
  assertOpenTransactionSize(transaction);
  const platformFeeRaw = swap && legBps > 0 ? deps.fees.feeFor("compound", swap.amount) : 0n;
  return { transaction: encode(transaction), lastValidBlockHeight: latest.lastValidBlockHeight, feeA, feeB, swap, platformFeeRaw, createdTokenAccounts: created, walletLamports: BigInt(walletInfo?.lamports ?? 0) };
}
