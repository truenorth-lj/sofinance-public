import "@/lib/engine-host";
import "server-only";

import { PublicKey, type Connection, type TransactionInstruction } from "@solana/web3.js";
import { MIN_SOL_LAMPORTS } from "@sofinance/engine/ids";
import { isTxOversizeError, JUPITER_ROUTE_ATTEMPTS } from "@sofinance/engine/jupiter-route-retry";
import { assertOpenTransactionSize, compactAtaInstructions, compileCompactOpenTransaction, openLookupTableReader } from "@sofinance/engine/open-transaction";
import type { SwapFeeConfig } from "@sofinance/engine/swap/fee";
import type { BuildRoute } from "@sofinance/engine/swap/jupiter";
import { swapRouteInstructions } from "@sofinance/engine/swap/instructions";
import type { OwnPool } from "@sofinance/engine/swap/own-pool";
import { ATOMIC_COMPUTE_UNIT_LIMIT, measuredComputeUnitLimit } from "@sofinance/engine/transaction-limits";
import type { DexFeeStrategy } from "./adapter";
import { DexError } from "./errors";
import { assertFeeWalletConfigured } from "./fee-wallet.server";
import { isNativeSolInput, nativeSolDepositInstructions, nativeSolSpend } from "./native-sol-input";
import { openSolNeed } from "./sol-need";
import { assertOpenInputBalance, solanaOpenSolParts, type OpenWalletState } from "./solana-open.server";
import {
  OPEN_NETWORK_FEE_LAMPORTS, SIGNATURE_LAMPORTS, compileV0, cuLimit, depositIntermediateRentAllowance, depositSwapLegs, encode, simulate, sol,
  type BuiltStep, type DepositSide,
} from "./solana-step.server";
import { mergeExcludeDexes } from "./swap-sim-retry";
import { feeRuleBps } from "./types";

/**
 * The open flow every two-token Solana venue (Orca Whirlpool, Byreal CLMM, Meteora DLMM) runs: plan the deposit sides
 * and fee, assemble 2/2 with the Jupiter route retry, and build 1/2 (setup) with its SOL check and simulation. What
 * differs per venue comes in as a small explicit strategy: its own instructions, rent, position check and fee-rule
 * check. The steps themselves (input, token accounts, wallet read) are in solana-open.server.ts. Nothing here signs
 * or sends.
 */

/** The venue's whole-transaction fee-rule check (`assertSwapOnlyFeeRule` or `assertMeteoraFeeRule`). */
type FeeRuleCheck = (instructions: TransactionInstruction[]) => void;

/** One pool side before the fee plan: how much of the input it gets. */
type DepositSideSpend<S extends string> = { side: S; mint: string; spend: bigint };

/**
 * The swapped sides and their fee. A side holding the input token is kept, the other is swapped. The rate comes from
 * the fee policy only, and a charging policy without a fee wallet throws MISCONFIGURED before anything is built. Each
 * swapped leg is floored on its own (a fee on the summed spend can be 1 raw unit higher).
 */
export function planDepositFee<S extends string>(input: {
  dexId: string; op: "open" | "add"; fees: DexFeeStrategy; feeConfig: () => SwapFeeConfig; inputToken: string; split: readonly DepositSideSpend<S>[];
}): { sides: DepositSide<S>[]; legBps: number; platformFeeRaw: bigint } {
  const { op, fees } = input;
  const sides = input.split.filter((item) => item.spend > 0n).map((item) => ({ ...item, swapped: item.mint !== input.inputToken }));
  const legBps = feeRuleBps(fees.policy[op]);
  assertFeeWalletConfigured({ dexId: input.dexId, op, charges: legBps > 0, feeWallet: input.feeConfig().wallet?.toBase58() ?? null });
  const platformFeeRaw = legBps ? sides.filter((side) => side.swapped).reduce((sum, side) => sum + fees.feeFor(op, side.spend), 0n) : 0n;
  return { sides, legBps, platformFeeRaw };
}

/** What a deposit spends and how it is split, as the route retry needs it. */
type SwapDepositPlan<S extends string> = { sides: readonly DepositSide<S>[]; inputMint: string; amount: bigint; legBps: number };

/**
 * Assembles a deposit (open 2/2, add, compound): [CU limit, prefix, wSOL wrap, swap legs, the venue's deposit
 * instruction, wSOL close]. The deposit instruction is sized from what the legs guarantee. On an oversize transaction
 * it retries the next Jupiter route constraints. `compactAtas`: drop Jupiter ATA creates for accounts that already
 * exist. Native SOL input: wrap the amount first, close the wSOL account last; `inputBefore` is the wSOL the wallet
 * held before (0 closes the account afterwards). `excludeDexes`: the swap-leg retry's AMM to route around (routing only;
 * slippage and the fee stay as built).
 */
export async function compileSwapDeposit<S extends string, D extends { instruction: TransactionInstruction }>(input: {
  connection: Connection;
  assertFeeRule: FeeRuleCheck;
  plan: SwapDepositPlan<S>;
  owner: string;
  blockhash: string;
  compactAtas: boolean;
  inputBefore: bigint;
  deposit: (amountOf: (side: S) => bigint, routes: readonly BuildRoute[]) => D;
  excludeDexes?: string | undefined;
  ownPool?: OwnPool | undefined;
  prefix?: TransactionInstruction[] | undefined;
}) {
  const { connection, plan } = input;
  let lastError: unknown;
  const lookupTables = openLookupTableReader(connection);
  const wallet = new PublicKey(input.owner);
  const native = isNativeSolInput(plan.inputMint) ? nativeSolDepositInstructions(wallet, plan.amount, input.inputBefore) : { prefix: [], suffix: [] };
  for (const attempt of JUPITER_ROUTE_ATTEMPTS) {
    const constraints = input.excludeDexes ? { ...attempt, excludeDexes: mergeExcludeDexes(attempt.excludeDexes, input.excludeDexes) } : attempt;
    const legs = await depositSwapLegs({ sides: plan.sides, inputMint: plan.inputMint, owner: input.owner, legBps: plan.legBps, constraints, ownPool: input.ownPool });
    const deposit = input.deposit(legs.amountOf, legs.routes);
    const body = [...(input.prefix ?? []), ...native.prefix, ...swapRouteInstructions(legs.routes, wallet), deposit.instruction, ...native.suffix];
    const instructions = input.compactAtas ? await compactAtaInstructions(connection, [cuLimit(ATOMIC_COMPUTE_UNIT_LIMIT), ...body]) : [cuLimit(ATOMIC_COMPUTE_UNIT_LIMIT), ...body];
    input.assertFeeRule(instructions);
    const tables = await lookupTables(legs.routes.flatMap((route) => Object.keys(route.addressesByLookupTableAddress ?? {}).map((key) => new PublicKey(key))));
    const compiled = compileCompactOpenTransaction({ payerKey: wallet, recentBlockhash: input.blockhash, instructions }, tables);
    try {
      assertOpenTransactionSize(compiled.transaction);
      return { instructions, tables: compiled.tables, transaction: compiled.transaction, deposit };
    } catch (error) {
      lastError = error;
      if (!isTxOversizeError(error) || legs.routes.length === 0) throw error;
    }
  }
  throw lastError;
}

/** The rent parts every open shows; a venue's rent may carry more. */
type SolanaOpenRent = { positionLamports: bigint; tokenAccountLamports: bigint; totalLamports: bigint };

/** One simulated account, as `simulate` returns it. */
type SimulatedAccount = NonNullable<Awaited<ReturnType<typeof simulate>>["accounts"]>[number] | undefined;

/** What a venue supplies to build step 1/2 (setup). */
type SolanaOpenStrategy<R extends SolanaOpenRent> = {
  connection: Connection;
  assertFeeRule: FeeRuleCheck;
  /** The new position's address (a PDA of the position mint, or the position keypair itself). */
  position: PublicKey;
  /** The wallet read, with `position` as the position account. */
  readWallet: () => Promise<OpenWalletState>;
  /** Rent the setup pays (position accounts + missing pool-token accounts, and any venue extra). */
  rent: (state: OpenWalletState) => Promise<R>;
  /** Shared pool storage the venue's open grows (Byreal tick arrays), shown in the SOL message; null when there is none. */
  sharedStorageLamports: (rent: R) => bigint | null;
  /** Assembles 2/2 against the not-yet-created position, so a dead-end route fails before any rent is paid. */
  draftDeposit: (state: OpenWalletState, blockhash: string) => Promise<unknown>;
  /** [CU limit, missing pool-token ATAs, the venue's open-position instruction]. */
  setupInstructions: (state: OpenWalletState, units: number) => TransactionInstruction[];
  /** Throws unless the simulated position account is the venue's position for this pool and range. */
  assertCreated: (account: SimulatedAccount) => void;
};

/**
 * 1/2: the wallet's own ATAs + the venue's open-position instruction, simulated. 2/2 is drafted first so rent is never
 * paid for a dead end. The SOL check covers the deposit (native SOL), rent, swap accounts, network fees and the reserve.
 */
export async function buildSolanaOpenSetup<R extends SolanaOpenRent>(
  strategy: SolanaOpenStrategy<R>, plan: { amount: bigint; inputMint: string }, owner: string,
): Promise<BuiltStep & { rent: R }> {
  const { connection } = strategy;
  const state = await strategy.readWallet();
  if (state.positionInfo) throw new DexError("INVALID_REQUEST", "That position key is already in use on chain. Start the open again so a fresh one is created.");
  assertOpenInputBalance(plan, state);
  const [rent, allowance, latest] = await Promise.all([strategy.rent(state), depositIntermediateRentAllowance(connection), connection.getLatestBlockhash("confirmed")]);
  await strategy.draftDeposit(state, latest.blockhash);
  const deposited = nativeSolSpend(plan.inputMint, plan.amount);
  const required = openSolNeed(solanaOpenSolParts(rent.totalLamports, allowance)) + deposited;
  if (state.walletLamports < required) {
    const storage = strategy.sharedStorageLamports(rent);
    throw new DexError("INSUFFICIENT_FUNDS", `Not enough SOL: this open needs about ${sol(required)} SOL (${deposited ? `the ${sol(deposited)} SOL you deposit, ` : ""}position rent ${sol(rent.positionLamports)} SOL, refunded when you fully withdraw, plus ${sol(rent.tokenAccountLamports)} SOL for new token accounts, ${storage === null ? "" : `${sol(storage)} SOL for shared tick-array storage, `}${sol(allowance)} SOL for temporary swap accounts, network fees and a ${sol(BigInt(MIN_SOL_LAMPORTS))} SOL reserve), and your wallet has ${sol(state.walletLamports)} SOL. Add about ${sol(required - state.walletLamports)} SOL to open. Your wallet may also add a priority fee to each step, which must fit in your SOL.`);
  }
  const wallet = new PublicKey(owner);
  const instructions = strategy.setupInstructions(state, ATOMIC_COMPUTE_UNIT_LIMIT);
  strategy.assertFeeRule(instructions);
  const sim = await simulate(connection, compileV0(wallet, latest.blockhash, instructions), [strategy.position, wallet], state.slot, "position setup");
  strategy.assertCreated(sim.accounts?.[0]);
  const solDebit = state.walletLamports - BigInt(sim.accounts?.[1]?.lamports ?? 0);
  if (solDebit > rent.totalLamports + OPEN_NETWORK_FEE_LAMPORTS) throw new DexError("UPSTREAM", "The setup simulation spends more SOL than the rent and fees shown, so nothing was sent.");
  const transaction = compileV0(wallet, latest.blockhash, strategy.setupInstructions(state, measuredComputeUnitLimit(sim.unitsConsumed ?? 0)));
  assertOpenTransactionSize(transaction);
  return { transaction: encode(transaction), lastValidBlockHeight: latest.lastValidBlockHeight, rent };
}

/**
 * Before assembling 2/2: the input is there, step 1's pool-token accounts have landed, and the wallet covers the
 * temporary swap accounts, the signature and a native-SOL deposit. Returns the swap-account allowance.
 */
export async function assertDepositStepFunds(connection: Connection, plan: { amount: bigint; inputMint: string }, state: OpenWalletState): Promise<bigint> {
  assertOpenInputBalance(plan, state);
  if (!state.ataAExists || !state.ataBExists) throw new DexError("POSITION_NOT_FOUND", "Your pool token accounts from step 1 of 2 are missing. Wait for step 1 to confirm and try again.");
  const allowance = await depositIntermediateRentAllowance(connection);
  const depositNeed = allowance + SIGNATURE_LAMPORTS + nativeSolSpend(plan.inputMint, plan.amount);
  if (state.walletLamports < depositNeed) {
    throw new DexError("INSUFFICIENT_FUNDS", `Not enough SOL to finish step 2 of 2: add about ${sol(depositNeed - state.walletLamports)} SOL, or close the empty position to get its rent back.`);
  }
  return allowance;
}

/** A simulated 2/2 rebuilt at its measured CU limit (the first instruction), fee rule and size checked again. */
export function finishAtMeasuredUnits(input: {
  built: { instructions: TransactionInstruction[]; tables: Parameters<typeof compileCompactOpenTransaction>[1] };
  unitsConsumed: number | null | undefined; wallet: PublicKey; blockhash: string; assertFeeRule: FeeRuleCheck;
}) {
  const instructions = input.built.instructions.map((ix, index) => (index === 0 ? cuLimit(measuredComputeUnitLimit(input.unitsConsumed ?? 0)) : ix));
  input.assertFeeRule(instructions);
  const transaction = compileCompactOpenTransaction({ payerKey: input.wallet, recentBlockhash: input.blockhash, instructions }, input.built.tables).transaction;
  assertOpenTransactionSize(transaction);
  return transaction;
}
