import "@/lib/engine-host";
import "server-only";

import { unpackAccount } from "@solana/spl-token";
import { PublicKey, type Connection, type TransactionInstruction } from "@solana/web3.js";
import { compileCompactOpenTransaction } from "@sofinance/engine/open-transaction";
import { assertAddSolBudget } from "./add-sol-need.server";
import { DexError } from "./errors";
import { accountData, compileV0, depositIntermediateRentAllowance, simulate, sumRent, type NewTokenAccount } from "./solana-step.server";
import { withSwapLegSimulationRetry } from "./swap-sim-retry";

/**
 * Add and compound steps that two or more two-token Solana venues (Orca Whirlpool, Byreal CLMM, Meteora DLMM) share,
 * used from each venue's manage.server.ts: the add SOL budget (all three), the add assembly with the Jupiter swap-leg
 * retry (Orca and Byreal add only; Meteora add has no Jupiter retry), the simulated liquidity check, and the claim-alone
 * simulation that measures a compound's fees (Orca, Meteora). What differs per venue (position reads, instructions,
 * fee-rule check, the deposit split, the compute limit) stays in the venue and comes in as arguments. Not every venue
 * rebuilds at the measured CU limit: Orca add, Orca compound and Meteora add use `finishAtMeasuredUnits`
 * (solana-open-flow.server.ts), while Byreal add is sent at the fixed `ATOMIC_COMPUTE_UNIT_LIMIT`. The simulated input
 * spend is `assertSimulatedDepositSpend` (solana-open.server.ts). Nothing here signs or sends.
 */

/** Token amount in a simulated token account (a missing account counts as 0). */
export function simulatedTokenAmount(data: Buffer | null, address: PublicKey, program: string) {
  if (!data) return 0n;
  const owner = new PublicKey(program);
  return unpackAccount(address, { data, owner, lamports: 0, executable: false }, owner).amount;
}

/**
 * The add or compound simulation must leave the position with more liquidity than before. `liquidityOf` reads the
 * venue's simulated position account (null when the data is not a position).
 */
export function assertSimulatedLiquidityGrew(data: Buffer | null, before: bigint, liquidityOf: (data: Buffer) => bigint | null, what: string) {
  const after = data ? liquidityOf(data) : null;
  if (after === null || after <= before) throw new DexError("UPSTREAM", `The ${what} simulation added no liquidity to the position, so nothing was sent.`);
}

/**
 * The SOL rule every add runs before it is built (the same as Meteora's add): fees, the new pool-token accounts
 * (`created`), temporary swap accounts and the MIN_SOL_LAMPORTS reserve. Returns that allowance, which also caps the
 * simulated SOL spend.
 */
export async function assertAddFunds(connection: Connection, input: {
  plan: { inputMint: string; amount: bigint }; tokenBalance: bigint; walletLamports: bigint; created: NewTokenAccount[];
}): Promise<bigint> {
  const allowance = await depositIntermediateRentAllowance(connection) + sumRent(input.created);
  assertAddSolBudget({ inputMint: input.plan.inputMint, amount: input.plan.amount, tokenBalance: input.tokenBalance, walletLamports: input.walletLamports, allowanceLamports: allowance });
  return allowance;
}

type DepositTables = Parameters<typeof compileCompactOpenTransaction>[1];

/**
 * An add's deposit with its missing pool-token account creates placed right after the compute limit (increase needs
 * both pool accounts even when one side is empty), compiled with the deposit's lookup tables and simulated over
 * `accounts` (position, wallet, input account). A swap leg that fails in simulation gets one fresh quote (without the
 * failing AMM when the logs name it).
 */
export async function simulateAddDeposit(input: {
  dex: string; connection: Connection; wallet: PublicKey; blockhash: string; creates: TransactionInstruction[];
  compileDeposit: (excludeDexes: string | undefined) => Promise<{ instructions: TransactionInstruction[]; tables: DepositTables }>;
  accounts: PublicKey[]; slot: number;
}) {
  const { built, sim } = await withSwapLegSimulationRetry({
    dex: input.dex, op: "add",
    build: async (excludeDexes) => {
      const compiled = await input.compileDeposit(excludeDexes);
      const instructions = [compiled.instructions[0]!, ...input.creates, ...compiled.instructions.slice(1)];
      const transaction = compileCompactOpenTransaction({ payerKey: input.wallet, recentBlockhash: input.blockhash, instructions }, compiled.tables).transaction;
      return { built: { instructions, tables: compiled.tables, transaction }, programIds: instructions.map((ix) => ix.programId.toBase58()) };
    },
    simulate: (next) => simulate(input.connection, next.transaction, input.accounts, input.slot, "add", input.dex),
  });
  return { built, sim };
}

type SimulatedTokenAccount = { address: PublicKey; program: string; balance: bigint };

/**
 * What a compound's claim pays out, from a simulation of the claim alone at the same state: each pool-token
 * account's simulated amount minus its balance before. Fees only grow, so the real claim pays at least this much.
 */
export async function simulateClaimedFees(input: {
  connection: Connection; wallet: PublicKey; blockhash: string; instructions: TransactionInstruction[]; slot: number;
  a: SimulatedTokenAccount; b: SimulatedTokenAccount;
}): Promise<{ a: bigint; b: bigint }> {
  const { a, b } = input;
  const sim = await simulate(input.connection, compileV0(input.wallet, input.blockhash, input.instructions), [a.address, b.address], input.slot, "fee claim");
  return {
    a: simulatedTokenAmount(accountData(sim.accounts?.[0]), a.address, a.program) - a.balance,
    b: simulatedTokenAmount(accountData(sim.accounts?.[1]), b.address, b.program) - b.balance,
  };
}
