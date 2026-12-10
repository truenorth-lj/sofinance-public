import "@/lib/engine-host";
import "server-only";

import { createAssociatedTokenAccountIdempotentInstruction, getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID, unpackAccount } from "@solana/spl-token";
import { PublicKey, type AccountInfo, type Connection, type TransactionInstruction } from "@solana/web3.js";
import { MIN_SOL_LAMPORTS, SLIPPAGE_BPS } from "@sofinance/engine/ids";
import { assertOpenTransactionSize } from "@sofinance/engine/open-transaction";
import { measuredComputeUnitLimit } from "@sofinance/engine/transaction-limits";
import type { OpenRequest } from "./adapter";
import { SOLANA_DEPOSIT_EXTRA_INPUTS } from "./deposit-inputs";
import { DexError } from "./errors";
import { assertDepositInputBalance, assertSimulatedInputSpend, nativeSolSpend } from "./native-sol-input";
import type { OpenSolParts } from "./sol-need";
import {
  OPEN_NETWORK_FEE_LAMPORTS, accountData, compileV0, cuLimit, encode, missingTokenAccountRents, publicKey, simulate, tokenAccount, type BuiltStep, type NewTokenAccount,
} from "./solana-step.server";

/**
 * The steps every two-token Solana open (Orca Whirlpool, Byreal CLMM, Meteora DLMM) runs the same way, around the
 * venue's own position accounts and instructions. Each venue maps its pool state to `TwoTokenPool` (side A = the
 * pool's first token: Orca A, Byreal 0, Meteora X) and keeps everything that differs (range, split, position rent,
 * open / increase instructions, position reads, fee-rule check) in its own open.server.ts.
 * Nothing here signs or sends, and nothing here charges a fee.
 */

/** A pool reduced to what the shared open steps need. */
export type TwoTokenPool = { poolId: string; mintA: string; mintB: string; tokenProgramA: string; tokenProgramB: string };

/** The wallet's associated token accounts for the pool's two tokens. */
export type PoolTokenAtas = { ataA: PublicKey; ataB: PublicKey };
export type PoolTokenAtasExist = { ataAExists: boolean; ataBExists: boolean };

/** Venue words in the input errors, so each venue keeps its own copy. */
type DepositInputCopy = {
  /** Full INPUT_TOKEN_UNSUPPORTED message. */
  unsupportedToken: string;
  /** Subject of the fixed-slippage message, e.g. "Orca deposits". */
  slippageSubject: string;
};

/** The input is a pool token or a shared extra input, a positive whole raw amount, at the fixed slippage. */
export function assertDepositInput(input: OpenRequest["input"], slippageBps: number, pool: TwoTokenPool, copy: DepositInputCopy) {
  if (![pool.mintA, pool.mintB, ...SOLANA_DEPOSIT_EXTRA_INPUTS.map((item) => item.id)].includes(input.token)) {
    throw new DexError("INPUT_TOKEN_UNSUPPORTED", copy.unsupportedToken);
  }
  if (!/^\d+$/.test(input.amountRaw) || BigInt(input.amountRaw) <= 0n) {
    throw new DexError("INVALID_REQUEST", "The deposit amount must be a whole number of the token's smallest units, above zero.");
  }
  if (slippageBps !== SLIPPAGE_BPS) {
    throw new DexError("INVALID_REQUEST", `${copy.slippageSubject} use a fixed ${SLIPPAGE_BPS / 100}% slippage limit; send slippageBps ${SLIPPAGE_BPS}.`);
  }
}

/** Token program of the input mint: the pool's own program for a pool token, SPL Token for the extra inputs. */
export function inputProgramFor(pool: TwoTokenPool, inputMint: string): string {
  if (inputMint === pool.mintA) return pool.tokenProgramA;
  if (inputMint === pool.mintB) return pool.tokenProgramB;
  return TOKEN_PROGRAM_ID.toBase58();
}

/**
 * `allowOwnerOffCurve` stays each venue's own choice (Orca and Byreal true, Meteora false). For an on-curve wallet the
 * address is the same either way; only an off-curve owner behaves differently.
 */
export function poolTokenAtas(pool: TwoTokenPool, owner: PublicKey, allowOwnerOffCurve: boolean): PoolTokenAtas {
  return {
    ataA: getAssociatedTokenAddressSync(new PublicKey(pool.mintA), owner, allowOwnerOffCurve, new PublicKey(pool.tokenProgramA)),
    ataB: getAssociatedTokenAddressSync(new PublicKey(pool.mintB), owner, allowOwnerOffCurve, new PublicKey(pool.tokenProgramB)),
  };
}

/** Whether `owner` already holds the pool's two token accounts (the quote has no position key yet). */
export async function ownerPoolTokenAccountsExist(connection: Connection, pool: TwoTokenPool, owner: string, allowOwnerOffCurve: boolean): Promise<PoolTokenAtasExist> {
  const wallet = publicKey(owner, "wallet");
  const { ataA, ataB } = poolTokenAtas(pool, wallet, allowOwnerOffCurve);
  const [a, b] = await connection.getMultipleAccountsInfo([ataA, ataB], "confirmed");
  return {
    ataAExists: tokenAccount(a ?? null, ataA, wallet, pool.mintA, pool.tokenProgramA).exists,
    ataBExists: tokenAccount(b ?? null, ataB, wallet, pool.mintB, pool.tokenProgramB).exists,
  };
}

/** Rent of the owner's missing pool-token accounts, per mint (each mint's program and extensions read on chain). */
export function missingPoolTokenAccountRents(connection: Connection, pool: TwoTokenPool, exists: PoolTokenAtasExist): Promise<NewTokenAccount[]> {
  return missingTokenAccountRents(connection, [...(exists.ataAExists ? [] : [pool.mintA]), ...(exists.ataBExists ? [] : [pool.mintB])]);
}

/** Idempotent creates for the pool-token accounts the wallet does not hold yet, A before B; the wallet pays. */
export function createMissingPoolAtas(wallet: PublicKey, pool: TwoTokenPool, state: PoolTokenAtas & PoolTokenAtasExist): TransactionInstruction[] {
  return [
    ...(state.ataAExists ? [] : [createAssociatedTokenAccountIdempotentInstruction(wallet, state.ataA, wallet, new PublicKey(pool.mintA), new PublicKey(pool.tokenProgramA))]),
    ...(state.ataBExists ? [] : [createAssociatedTokenAccountIdempotentInstruction(wallet, state.ataB, wallet, new PublicKey(pool.mintB), new PublicKey(pool.tokenProgramB))]),
  ];
}

/** The SOL parts of an open; the setup check and the quote (so the dialog) both use this. */
export const solanaOpenSolParts = (rentLamports: bigint, swapAccountsLamports: bigint): OpenSolParts => ({
  rentLamports, networkFeeLamports: OPEN_NETWORK_FEE_LAMPORTS, swapAccountsLamports, reserveLamports: BigInt(MIN_SOL_LAMPORTS),
});

/** The input a deposit spends. */
type DepositInput = { amount: bigint; inputMint: string; inputProgram: string };

export type OpenWalletState = PoolTokenAtas & PoolTokenAtasExist & {
  walletLamports: bigint;
  inputAta: PublicKey;
  inputBalance: bigint;
  positionInfo: AccountInfo<Buffer> | null;
  slot: number;
};

/** One read of the wallet, its pool-token and input accounts, and the venue's position account. */
export async function readOpenWallet(
  connection: Connection, pool: TwoTokenPool, input: Pick<DepositInput, "inputMint" | "inputProgram">, owner: string, position: PublicKey, allowOwnerOffCurve: boolean,
): Promise<OpenWalletState> {
  const wallet = new PublicKey(owner);
  const { ataA, ataB } = poolTokenAtas(pool, wallet, allowOwnerOffCurve);
  const inputAta = getAssociatedTokenAddressSync(new PublicKey(input.inputMint), wallet, allowOwnerOffCurve, new PublicKey(input.inputProgram));
  const { context, value } = await connection.getMultipleAccountsInfoAndContext([wallet, ataA, ataB, inputAta, position], "confirmed");
  const [walletInfo, ataAInfo, ataBInfo, inputInfo, positionInfo] = value;
  const a = tokenAccount(ataAInfo ?? null, ataA, wallet, pool.mintA, pool.tokenProgramA);
  const b = tokenAccount(ataBInfo ?? null, ataB, wallet, pool.mintB, pool.tokenProgramB);
  const inputAccount = tokenAccount(inputInfo ?? null, inputAta, wallet, input.inputMint, input.inputProgram);
  return {
    walletLamports: BigInt(walletInfo?.lamports ?? 0), ataA, ataB, inputAta, ataAExists: a.exists, ataBExists: b.exists,
    inputBalance: inputAccount.amount, positionInfo: positionInfo ?? null, slot: context.slot,
  };
}

/** The input covers the amount: the token account, or for native SOL the wallet's SOL (plus `solNeedLamports`). */
export function assertOpenInputBalance(plan: Pick<DepositInput, "amount" | "inputMint">, state: Pick<OpenWalletState, "inputBalance" | "walletLamports">, solNeedLamports = 0n) {
  assertDepositInputBalance({ inputMint: plan.inputMint, amount: plan.amount, tokenBalance: state.inputBalance, walletLamports: state.walletLamports, solNeedLamports });
}

/**
 * After simulating a deposit with accounts [position, wallet, input ATA]: the SOL debit cap (plus the deposit itself for
 * native SOL) and the input-account spend.
 */
export function assertSimulatedDepositSpend(
  plan: DepositInput, state: Pick<OpenWalletState, "inputAta" | "inputBalance" | "walletLamports">,
  sim: { accounts?: ({ lamports: number; data: string[] } | null)[] | null }, allowance: bigint, what: string,
) {
  const solDebit = state.walletLamports - BigInt(sim.accounts?.[1]?.lamports ?? 0);
  if (solDebit > allowance + nativeSolSpend(plan.inputMint, plan.amount)) throw new DexError("UPSTREAM", `The ${what} simulation spends more SOL than allowed, so nothing was sent.`);
  const inputAfter = accountData(sim.accounts?.[2]);
  const inputProgram = new PublicKey(plan.inputProgram);
  const remaining = inputAfter ? unpackAccount(state.inputAta, { data: inputAfter, owner: inputProgram, lamports: 0, executable: false }, inputProgram).amount : 0n;
  assertSimulatedInputSpend({ inputMint: plan.inputMint, amount: plan.amount, before: state.inputBalance, after: remaining, what });
}

/** Compute units the close is simulated with before its measured limit is set. */
const CLOSE_SIMULATION_UNITS = 200_000;

/**
 * Recovery close of an empty position whose rent goes back to the wallet: simulate at a fixed limit, require a positive
 * refund to the wallet, then rebuild at the measured limit. The venue has already checked the position (owned, empty)
 * and passes its own close instruction and fee-rule check.
 */
export async function buildRefundingClose(input: {
  connection: Connection;
  wallet: PublicKey;
  position: PublicKey;
  slot: number;
  closeInstruction: TransactionInstruction;
  assertFeeRule: (instructions: TransactionInstruction[]) => void;
}): Promise<BuiltStep & { refundLamports: bigint }> {
  const { connection, wallet } = input;
  const walletInfo = await connection.getAccountInfo(wallet, "confirmed");
  const latest = await connection.getLatestBlockhash("confirmed");
  const close = (units: number) => [cuLimit(units), input.closeInstruction];
  input.assertFeeRule(close(CLOSE_SIMULATION_UNITS));
  const sim = await simulate(connection, compileV0(wallet, latest.blockhash, close(CLOSE_SIMULATION_UNITS)), [input.position, wallet], input.slot, "close");
  const refund = BigInt(sim.accounts?.[1]?.lamports ?? 0) - BigInt(walletInfo?.lamports ?? 0);
  if (refund <= 0n) throw new DexError("UPSTREAM", "The close simulation did not return the position rent, so nothing was sent.");
  const transaction = compileV0(wallet, latest.blockhash, close(measuredComputeUnitLimit(sim.unitsConsumed ?? 0)));
  assertOpenTransactionSize(transaction);
  return { transaction: encode(transaction), lastValidBlockHeight: latest.lastValidBlockHeight, refundLamports: refund };
}
