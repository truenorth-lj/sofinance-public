import "@/lib/engine-host";
import "server-only";

import { unpackAccount } from "@solana/spl-token";
import { ComputeBudgetProgram, SystemProgram, TransactionMessage, VersionedTransaction, PublicKey, type AccountInfo, type Connection, type TransactionInstruction } from "@solana/web3.js";
import { withContextSlotRetry } from "@sofinance/engine/rpc/context-slot";
import { associatedTokenAccountRents, maxAssociatedTokenAccountSpace } from "@sofinance/engine/token-account-rent";
import { assertNoDirectFeeWalletInstructions, type SwapFeeConfig } from "@sofinance/engine/swap/fee";
import { feeSwapLeg } from "@sofinance/engine/swap/leg";
import type { BuildRoute } from "@sofinance/engine/swap/jupiter";
import type { JupiterRouteConstraints } from "@sofinance/engine/jupiter-route-retry";
import { checkPoolMint, type PoolMintRestriction } from "@sofinance/engine/token-safety";
import { shortAddress as short } from "@/lib/format/address";
import { DexError } from "./errors";
import { isOwnSolWrapTransfer } from "./native-sol-input";
import { SimulationFailedError } from "./swap-sim-retry";

/**
 * Solana step plumbing shared by the hand-built DEX adapters (Meteora DLMM, Orca Whirlpool): address parsing, wallet
 * token-account checks, rent reads, compile / simulate / encode, the pool-mint Token-2022 guard, per-side Jupiter fee
 * legs and the "no instruction touches the fee wallet, no bare SOL transfer" rule. DEX-neutral: nothing here imports a
 * DEX's own files. Nothing here signs or sends.
 */

/**
 * Base fee per signature. Every SOL check and simulation cap here counts simulated rent plus this base fee only, never
 * the wallet's priority fee: a wallet that can signAndSendTransaction sends every DEX-route step itself and may add its own
 * SetComputeUnitPrice (Phantom: 97,502 lamports on a 2026-11-01 setup step). That fee is shown and approved in the
 * wallet and is covered by the `MIN_SOL_LAMPORTS` (0.01 SOL) reserve each check keeps (PM, 2026-11-01). A sign-only
 * wallet's step is relayed instead, under the 0.01 SOL wallet priority-fee ceiling.
 */
export const SIGNATURE_LAMPORTS = 5_000n;

export { short };
export const sol = (lamports: bigint) => (Number(lamports) / 1e9).toFixed(4);

export function publicKey(value: string, what: string) {
  try {
    return new PublicKey(value);
  } catch {
    throw new DexError("INVALID_REQUEST", `The ${what} is not a valid Solana address.`);
  }
}

/** A wallet token account a step creates, and its rent (lamports) for that mint's program and extensions. */
export type NewTokenAccount = { mint: string; rentLamports: bigint };

export const sumRent = (accounts: NewTokenAccount[]) => accounts.reduce((sum, item) => sum + item.rentLamports, 0n);

/** Signatures across the two open steps: 1/2 wallet + position, 2/2 wallet. */
export const OPEN_NETWORK_FEE_LAMPORTS = 3n * SIGNATURE_LAMPORTS;

/** Swap-route temporary accounts a deposit may open and close (Jupiter setup / wrapped SOL). */
const DEPOSIT_INTERMEDIATE_ACCOUNTS = 2n;

/**
 * SOL a deposit's swap legs may hold in temporary token accounts: their mints are not known before routing, so each is
 * priced at the largest account the Associated Token Program can create (every required Token-2022 account extension),
 * at the live rent rate.
 */
export async function depositIntermediateRentAllowance(connection: Connection): Promise<bigint> {
  return DEPOSIT_INTERMEDIATE_ACCOUNTS * BigInt(await connection.getMinimumBalanceForRentExemption(maxAssociatedTokenAccountSpace(), "confirmed"));
}

export function tokenAccount(info: AccountInfo<Buffer> | null, address: PublicKey, owner: PublicKey, mint: string, program: string) {
  if (!info) return { exists: false, amount: 0n };
  if (info.owner.toBase58() !== program) throw new DexError("UPSTREAM", `Your token account ${short(address.toBase58())} is owned by an unexpected program.`);
  const account = unpackAccount(address, info, info.owner);
  if (!account.owner.equals(owner) || account.mint.toBase58() !== mint) throw new DexError("UPSTREAM", `Your token account ${short(address.toBase58())} does not match its owner or token.`);
  if (account.isFrozen) throw new DexError("TOKEN_RESTRICTED", `Your token account for ${short(mint)} is frozen by the token's issuer, so it can't be used.`);
  return { exists: true, amount: account.amount };
}

export const cuLimit = (units: number) => ComputeBudgetProgram.setComputeUnitLimit({ units });
export const compileV0 = (payer: PublicKey, blockhash: string, instructions: TransactionInstruction[]) =>
  new VersionedTransaction(new TransactionMessage({ payerKey: payer, recentBlockhash: blockhash, instructions }).compileToV0Message());

export async function simulate(connection: Connection, transaction: VersionedTransaction, addresses: PublicKey[], minContextSlot: number, what: string) {
  const result = await withContextSlotRetry(() => connection.simulateTransaction(transaction, {
    sigVerify: false, commitment: "confirmed", minContextSlot, accounts: { encoding: "base64", addresses: addresses.map((a) => a.toBase58()) },
  }));
  // Same plain message as before; the typed error also carries the logs for the swap-leg retry and the server log.
  if (result.value.err) throw new SimulationFailedError(what, result.value.err, result.value.logs ?? []);
  return result.value;
}

export const accountData = (account: { data: string[] } | null | undefined) => (account?.data?.[0] ? Buffer.from(account.data[0], "base64") : null);

export type BuiltStep = { transaction: string; lastValidBlockHeight: number };

export const encode = (transaction: VersionedTransaction) => Buffer.from(transaction.serialize()).toString("base64");

/** Rent of the wallet token accounts a step creates, per mint (each mint's program and extensions read on chain). */
export async function missingTokenAccountRents(connection: Connection, mints: string[]): Promise<NewTokenAccount[]> {
  if (!mints.length) return [];
  try {
    return (await associatedTokenAccountRents(connection, mints)).map(({ mint, rentLamports }) => ({ mint, rentLamports }));
  } catch (error) {
    if (error instanceof DexError) throw error;
    throw new DexError("UPSTREAM", `The rent for your new token account could not be read from chain: ${error instanceof Error ? error.message : String(error)}`);
  }
}

const RESTRICTION_TEXT: Record<PoolMintRestriction, string> = {
  transfer_hook: "runs its issuer's transfer hook on every transfer",
  paused: "has transfers paused by its issuer",
  transfer_fee: "charges a transfer fee",
};

/**
 * The Token-2022 guard every DEX runs on both pool mints before building: the mint, read fresh, is owned by the program
 * the pool declares and carries no active transfer hook, pause or transfer fee. Returns the decoded mint.
 */
export function assertPoolMintUsable(address: string, info: AccountInfo<Buffer> | null, expectedProgram: string, label = "Pool") {
  let checked: ReturnType<typeof checkPoolMint>;
  try {
    checked = checkPoolMint(address, info, expectedProgram, label);
  } catch (error) {
    throw new DexError("UPSTREAM", `This pool's token ${short(address)} could not be checked on chain: ${error instanceof Error ? error.message : String(error)}.`);
  }
  if (checked.restrictions.length) {
    throw new DexError("TOKEN_RESTRICTED", `This pool's token ${short(address)} ${checked.restrictions.map((r) => RESTRICTION_TEXT[r]).join(" and ")}, so SoFinance can't move it safely. Nothing was built.`);
  }
  return checked.mint;
}

export class DirectSolTransferError extends Error {
  constructor() {
    super("A DEX step must not contain a direct SOL transfer.");
    this.name = "DirectSolTransferError";
  }
}

/**
 * The fee rule every built step passes: the fee is only inside the Jupiter swap, never a direct transfer (Phantom flags
 * those). The one SystemProgram transfer allowed is a native-SOL deposit wrapping the signer's SOL into its own wSOL
 * account (`isOwnSolWrapTransfer`); it never reaches the fee wallet.
 */
export function assertSwapOnlyFeeRule(instructions: TransactionInstruction[], config: SwapFeeConfig, onSystemTransfer: () => Error = () => new DirectSolTransferError()) {
  assertNoDirectFeeWalletInstructions(instructions, config.wallet);
  for (const ix of instructions) {
    if (isOwnSolWrapTransfer(ix)) continue;
    if (ix.programId.equals(SystemProgram.programId) && ix.data.length >= 4 && ix.data.readUInt32LE(0) === 2) throw onSystemTransfer();
  }
}

/** One pool side an input is spent on: kept when it already is the input token, swapped (and charged) otherwise. */
export type DepositSide<S extends string> = { side: S; mint: string; spend: bigint; swapped: boolean };

/**
 * Jupiter legs for a deposit: each swapped side is one `feeSwapLeg` (fee = `platformFeeBps` in the input mint, into
 * the fee wallet's pre-existing ATA); a kept side deposits its spend as is. Returns the minimum amount out per side.
 */
export async function depositSwapLegs<S extends string>(input: {
  sides: readonly DepositSide<S>[]; inputMint: string; owner: string; legBps: number; constraints: JupiterRouteConstraints;
  /** When set, a swap of this pool's two tokens is asked to use this pool (and its venue label). */
  ownPool?: { poolId: string; mintA: string; mintB: string; dex?: string };
}) {
  const legs = await Promise.all(input.sides.map(async (side) => {
    if (!side.swapped) return { side: side.side, minOut: side.spend, route: null as BuildRoute | null };
    // buildRoute validates the requested fee rate and writable fee recipient. A valid input-mint fee can floor to zero raw units.
    const leg = await feeSwapLeg({
      wallet: input.owner, inputMint: input.inputMint, outputMint: side.mint, spend: side.spend, feeBps: input.legBps,
      inputFee: input.legBps > 0, build: true, constraints: input.constraints, ...(input.ownPool ? { ownPool: input.ownPool } : {}),
    });
    return { side: side.side, minOut: leg.minOut, route: leg.route as BuildRoute | null };
  }));
  const amountOf = (side: S) => legs.filter((l) => l.side === side).reduce((sum, l) => sum + l.minOut, 0n);
  return { amountOf, routes: legs.flatMap((l) => (l.route ? [l.route] : [])) };
}
