import "@/lib/engine-host";
import "server-only";

import { createAssociatedTokenAccountIdempotentInstruction, unpackAccount } from "@solana/spl-token";
import { PublicKey, type TransactionInstruction } from "@solana/web3.js";
import { byrealDecreaseLiquidityInstruction, type ByrealLiquidityAccounts } from "@sofinance/engine/protocols/byreal/instructions";
import { decodeByrealPersonalPosition, isByrealPersonalPosition } from "@sofinance/engine/protocols/byreal/layout";
import { BYREAL_JUPITER_DEX } from "@sofinance/engine/protocols/byreal/constants";
import { feeSwapLeg } from "@sofinance/engine/swap/leg";
import { swapRouteInstructions } from "@sofinance/engine/swap/instructions";
import type { BuildRoute } from "@sofinance/engine/swap/jupiter";
import type { OwnPool } from "@sofinance/engine/swap/own-pool";
import { JUPITER_ROUTE_ATTEMPTS, isTxOversizeError } from "@sofinance/engine/jupiter-route-retry";
import { assertOpenTransactionSize, compactAtaInstructions, compileCompactOpenTransaction, openLookupTableReader } from "@sofinance/engine/open-transaction";
import { ATOMIC_COMPUTE_UNIT_LIMIT, measuredComputeUnitLimit } from "@sofinance/engine/transaction-limits";
import { DexError } from "../errors";
import { assertFeeWalletConfigured } from "../fee-wallet.server";
import {
  SIGNATURE_LAMPORTS, accountData, assertSwapOnlyFeeRule, compileV0, cuLimit, depositIntermediateRentAllowance, encode, missingTokenAccountRents, simulate, sumRent, tokenAccount,
  type BuiltStep, type NewTokenAccount,
} from "../solana-step.server";
import { feeRuleBps } from "../types";
import { byrealClmmDescriptor } from "./descriptor";
import { byrealDepositSplit, byrealIncreaseFor, poolTokenAccounts, readByrealPool, readOwnedByrealPosition, type ByrealOpenDeps } from "./open.server";

/**
 * Byreal claim and compound behind the shared DEX contract, one wallet step each. Byreal's `decrease_liquidity_v2` pays out the
 * position's accrued fees with the principal, so a claim is a decrease of zero liquidity: it settles the position's fees and
 * sends them to the owner's two pool-token accounts.
 *   claim     `decrease_liquidity_v2` for 0 liquidity (no fee).
 *   compound  claim, then (when the claimed fees are lopsided for the range) one Jupiter leg that swaps the excess side into
 *             the other (the descriptor's `compound` rule: 10 bps on the swapped leg only, inside the swap), then
 *             `increase_liquidity_v2` capped at exactly the claimed amounts and sized to fit a small pool-price move
 *             (`BYREAL_COMPOUND_PRICE_TOLERANCE_BPS`), one transaction. The simulation must show none of
 *             the wallet's own pool tokens spent.
 * Every op reads the position fresh (the owner's NFT account must hold its NFT, else POSITION_NOT_FOUND before anything is
 * built), refuses a pool that has withdrawals switched off, never creates a tick array, runs `assertSwapOnlyFeeRule`, and is
 * simulated before it is returned. Nothing here signs or sends.
 */

const BPS = 10_000n;
/** Skip the compound swap when the lopsided part is under this share of the claimed value (it would cost more than it adds). */
const COMPOUND_MIN_SWAP_BPS = 100n;
/**
 * The pool price move, in bps of price, a compound's deposit must still fit between prepare and landing. Byreal ranges
 * can be a few ticks wide, where a move far under one tick shifts the token mix by percent: sized at the current price
 * alone (with only an amount buffer) the deposit failed PriceSlippageCheck whenever SPCX/SPCXx traded in the seconds
 * before the wallet approved (2026-12-09 22:37 on-chain 6021; 2026-12-10 23:41 the wallet refused to send). What the band
 * leaves out of the deposit stays in the wallet's pool-token accounts; nothing extra is charged.
 */
const BYREAL_COMPOUND_PRICE_TOLERANCE_BPS = 1;

async function ownedContext(deps: ByrealOpenDeps, positionMint: string, owner: string) {
  const owned = await readOwnedByrealPosition(deps.connection, positionMint, owner, null);
  const pool = await readByrealPool(deps, owned.position.poolId);
  if ((pool.state.status & 2) !== 0) throw new DexError("UNSUPPORTED", "This Byreal pool is not allowing withdrawals right now, so fees cannot be claimed.");
  const wallet = new PublicKey(owner);
  const atas = poolTokenAccounts(pool, wallet);
  const [info0, info1] = await deps.connection.getMultipleAccountsInfo([atas.ata0, atas.ata1], "confirmed");
  const t0 = tokenAccount(info0 ?? null, atas.ata0, wallet, pool.state.mint0, pool.tokenProgram0);
  const t1 = tokenAccount(info1 ?? null, atas.ata1, wallet, pool.state.mint1, pool.tokenProgram1);
  const range = { tickLower: owned.position.tickLower, tickUpper: owned.position.tickUpper };
  const accounts: ByrealLiquidityAccounts & { recipient0: PublicKey; recipient1: PublicKey } = {
    pool: new PublicKey(pool.poolId), owner: wallet, nftMint: new PublicKey(positionMint), nftAccount: owned.positionTokenAccount,
    ...range, tickSpacing: pool.state.tickSpacing, tokenAccount0: atas.ata0, tokenAccount1: atas.ata1, recipient0: atas.ata0, recipient1: atas.ata1,
    vault0: new PublicKey(pool.state.vault0), vault1: new PublicKey(pool.state.vault1),
    mint0: new PublicKey(pool.state.mint0), mint1: new PublicKey(pool.state.mint1),
  };
  return { owned, pool, wallet, atas, range, accounts, balances: { a: t0.amount, b: t1.amount }, exists: { ata0: t0.exists, ata1: t1.exists } };
}

type Ctx = Awaited<ReturnType<typeof ownedContext>>;

function createMissingAtas(ctx: Ctx): TransactionInstruction[] {
  const { pool, wallet, atas, exists } = ctx;
  return [
    ...(exists.ata0 ? [] : [createAssociatedTokenAccountIdempotentInstruction(wallet, atas.ata0, wallet, new PublicKey(pool.state.mint0), new PublicKey(pool.tokenProgram0))]),
    ...(exists.ata1 ? [] : [createAssociatedTokenAccountIdempotentInstruction(wallet, atas.ata1, wallet, new PublicKey(pool.state.mint1), new PublicKey(pool.tokenProgram1))]),
  ];
}

const missingMints = (ctx: Ctx) => [...(ctx.exists.ata0 ? [] : [ctx.pool.state.mint0]), ...(ctx.exists.ata1 ? [] : [ctx.pool.state.mint1])];

/** A zero-liquidity decrease: settles the position's fees and pays them to the owner's pool-token accounts. */
const claimInstructions = (ctx: Ctx): TransactionInstruction[] => [
  byrealDecreaseLiquidityInstruction(ctx.accounts, { liquidity: 0n, amount0Min: 0n, amount1Min: 0n }),
];

function amountOf(ctx: Ctx, data: Buffer | null, side: "a" | "b") {
  if (!data) return 0n;
  const address = side === "a" ? ctx.atas.ata0 : ctx.atas.ata1;
  const program = new PublicKey(side === "a" ? ctx.pool.tokenProgram0 : ctx.pool.tokenProgram1);
  return unpackAccount(address, { data, owner: program, lamports: 0, executable: false }, program).amount;
}

export async function buildByrealClaim(deps: ByrealOpenDeps, positionMint: string, owner: string): Promise<BuiltStep & { createdTokenAccounts: NewTokenAccount[] }> {
  const ctx = await ownedContext(deps, positionMint, owner);
  const created = await missingTokenAccountRents(deps.connection, missingMints(ctx));
  const { connection } = deps;
  const latest = await connection.getLatestBlockhash("confirmed");
  const instructions = (units: number) => [cuLimit(units), ...createMissingAtas(ctx), ...claimInstructions(ctx)];
  assertSwapOnlyFeeRule(instructions(ATOMIC_COMPUTE_UNIT_LIMIT), deps.feeConfig());
  const walletInfo = await connection.getAccountInfo(ctx.wallet, "confirmed");
  const sim = await simulate(connection, compileV0(ctx.wallet, latest.blockhash, instructions(ATOMIC_COMPUTE_UNIT_LIMIT)), [ctx.owned.positionAddress, ctx.wallet, ctx.atas.ata0, ctx.atas.ata1], ctx.owned.slot, "claim");
  const solDebit = BigInt(walletInfo?.lamports ?? 0) - BigInt(sim.accounts?.[1]?.lamports ?? 0);
  if (solDebit > sumRent(created) + SIGNATURE_LAMPORTS) throw new DexError("UPSTREAM", "The claim simulation spends more SOL than the rent and fees shown, so nothing was sent.");
  if (amountOf(ctx, accountData(sim.accounts?.[2]), "a") < ctx.balances.a || amountOf(ctx, accountData(sim.accounts?.[3]), "b") < ctx.balances.b) {
    throw new DexError("UPSTREAM", "The claim simulation reduces your pool tokens, so nothing was sent.");
  }
  const position = accountData(sim.accounts?.[0]);
  if (!position || !isByrealPersonalPosition(position) || decodeByrealPersonalPosition(position).liquidity !== ctx.owned.position.liquidity) {
    throw new DexError("UPSTREAM", "The claim simulation changed the position's liquidity, so nothing was sent.");
  }
  const transaction = compileV0(ctx.wallet, latest.blockhash, instructions(measuredComputeUnitLimit(sim.unitsConsumed ?? 0)));
  assertOpenTransactionSize(transaction);
  return { transaction: encode(transaction), lastValidBlockHeight: latest.lastValidBlockHeight, createdTokenAccounts: created };
}

/** Which side to swap so the claimed fees match the range's mix at the pool price (null = close enough, no swap). */
export function byrealCompoundSwap(sqrtPriceX64: bigint, range: { tickLower: number; tickUpper: number }, fee0: bigint, fee1: bigint): { from: "a" | "b"; amount: bigint } | null {
  const valueA = (fee0 * sqrtPriceX64 * sqrtPriceX64) >> 128n;
  const total = valueA + fee1;
  if (total === 0n) return null;
  const target = byrealDepositSplit(total, sqrtPriceX64, range.tickLower, range.tickUpper); // in token-1 value units
  const minSwap = (total * COMPOUND_MIN_SWAP_BPS) / BPS;
  if (valueA > target.a) {
    const excessValue = valueA - target.a;
    if (excessValue < minSwap) return null;
    const amount = (excessValue << 128n) / (sqrtPriceX64 * sqrtPriceX64);
    return amount > 0n ? { from: "a", amount: amount > fee0 ? fee0 : amount } : null;
  }
  const excess1 = fee1 - target.b;
  if (excess1 < minSwap || excess1 <= 0n) return null;
  return { from: "b", amount: excess1 };
}

export type ByrealCompoundBuilt = BuiltStep & {
  feeA: bigint; feeB: bigint; swap: { from: "a" | "b"; amount: bigint } | null; platformFeeRaw: bigint; createdTokenAccounts: NewTokenAccount[];
  /** Wallet SOL read while preparing (before this transaction), for Compound all's fee-payer budget. */
  walletLamports: bigint;
};

export async function buildByrealCompound(deps: ByrealOpenDeps, positionMint: string, owner: string): Promise<ByrealCompoundBuilt> {
  const ctx = await ownedContext(deps, positionMint, owner);
  if (ctx.owned.position.liquidity === 0n) throw new DexError("INVALID_REQUEST", "This Byreal position holds no liquidity, so there is nothing to compound into.");
  if ((ctx.pool.state.status & 1) !== 0) throw new DexError("UNSUPPORTED", "This Byreal pool is not accepting new liquidity right now.");
  const { connection } = deps;
  const created = await missingTokenAccountRents(connection, missingMints(ctx));
  const createdRent = sumRent(created);
  const latest = await connection.getLatestBlockhash("confirmed");
  // 1. What the claim pays out, from a simulation of the claim alone at the same state.
  const claimOnly = [cuLimit(ATOMIC_COMPUTE_UNIT_LIMIT), ...createMissingAtas(ctx), ...claimInstructions(ctx)];
  const claimSim = await simulate(connection, compileV0(ctx.wallet, latest.blockhash, claimOnly), [ctx.atas.ata0, ctx.atas.ata1], ctx.owned.slot, "fee claim");
  const feeA = amountOf(ctx, accountData(claimSim.accounts?.[0]), "a") - ctx.balances.a;
  const feeB = amountOf(ctx, accountData(claimSim.accounts?.[1]), "b") - ctx.balances.b;
  if (feeA <= 0n && feeB <= 0n) throw new DexError("INVALID_REQUEST", "This Byreal position has no fees to compound yet.");
  // 2. Rebalance the lopsided side (fee rule `compound`, inside the Jupiter swap), then deposit at most what was claimed.
  const swap = byrealCompoundSwap(ctx.pool.state.sqrtPriceX64, ctx.range, feeA, feeB);
  const legBps = feeRuleBps(deps.fees.policy.compound);
  assertFeeWalletConfigured({ dexId: byrealClmmDescriptor.id, op: "compound", charges: !!swap && legBps > 0, feeWallet: deps.feeConfig().wallet?.toBase58() ?? null });
  const mints = { a: ctx.pool.state.mint0, b: ctx.pool.state.mint1 };
  const ownPool: OwnPool = { poolId: ctx.pool.poolId, mintA: ctx.pool.state.mint0, mintB: ctx.pool.state.mint1, dex: BYREAL_JUPITER_DEX };
  const lookupTables = openLookupTableReader(connection);
  let compiled: { instructions: TransactionInstruction[]; tables: Awaited<ReturnType<typeof lookupTables>> } | null = null;
  let lastError: unknown;
  for (const constraints of swap ? JUPITER_ROUTE_ATTEMPTS : JUPITER_ROUTE_ATTEMPTS.slice(0, 1)) {
    let route: BuildRoute | null = null;
    let availA = feeA, availB = feeB;
    if (swap) {
      const leg = await feeSwapLeg({
        wallet: owner, inputMint: mints[swap.from], outputMint: mints[swap.from === "a" ? "b" : "a"], spend: swap.amount, feeBps: legBps,
        inputFee: legBps > 0, build: true, constraints, ownPool,
      });
      route = leg.route as BuildRoute;
      if (swap.from === "a") { availA -= swap.amount; availB += leg.minOut; } else { availB -= swap.amount; availA += leg.minOut; }
    }
    const increase = byrealIncreaseFor({ pool: ctx.pool, ...ctx.range }, ctx.accounts, availA, availB, { priceToleranceBps: BYREAL_COMPOUND_PRICE_TOLERANCE_BPS });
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
  const sim = await simulate(connection, compile(compiled.instructions), [ctx.owned.positionAddress, ctx.wallet, ctx.atas.ata0, ctx.atas.ata1], ctx.owned.slot, "compound");
  const after = accountData(sim.accounts?.[0]);
  if (!after || !isByrealPersonalPosition(after) || decodeByrealPersonalPosition(after).liquidity <= ctx.owned.position.liquidity) {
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
