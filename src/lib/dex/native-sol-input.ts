import { createCloseAccountInstruction, getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { PublicKey, SystemProgram, type TransactionInstruction } from "@solana/web3.js";
import { NATIVE_SOL_MINT } from "@sofinance/engine/ids";
import { wrapNativeSolInstructions } from "@sofinance/engine/swap/collection";
import { DexError } from "./errors";

/**
 * Native SOL as a deposit input (open and Add) for the hand-built DEX adapters (Meteora DLMM, Orca Whirlpool). DEX-neutral:
 * nothing here imports a DEX's own files. The shape is the one the Raydium Add already ships (`raydium-clmm/selected-zap.server.ts`):
 *   1. wrap the whole input once into the wallet's own wSOL account (create idempotent, transfer to it, sync native);
 *   2. the deposit's Jupiter legs then spend from that wSOL like any token input (fee = Jupiter `platformFeeBps` in the
 *      input mint, into the fee wallet's pre-created wSOL ATA). A pool side that is itself wSOL is kept, not swapped;
 *   3. close the wSOL account afterwards so any remainder and its rent come back as SOL, but only when it held no wSOL
 *      before this deposit: wSOL the wallet already had is never unwrapped or spent.
 * The request names native SOL by the wrapped SOL mint id (`NATIVE_SOL_MINT`); the amount is drawn from the wallet's SOL.
 */

export const isNativeSolInput = (mint: string) => mint === NATIVE_SOL_MINT;

/** The wallet's own wSOL account (SPL Token ATA) the input is wrapped into. */
export const nativeSolAta = (owner: PublicKey) => getAssociatedTokenAddressSync(new PublicKey(NATIVE_SOL_MINT), owner, false, TOKEN_PROGRAM_ID);

/**
 * Wrap before the deposit body and close after it. `wrappedBefore` is the wallet's wSOL balance read before building:
 * a wallet that already holds wSOL keeps its account (and its wSOL); only the deposit's own wrap is spent.
 */
export function nativeSolDepositInstructions(owner: PublicKey, lamports: bigint, wrappedBefore: bigint): { prefix: TransactionInstruction[]; suffix: TransactionInstruction[] } {
  if (lamports <= 0n) throw new DexError("INVALID_REQUEST", "The deposit amount must be above zero.");
  return {
    prefix: wrapNativeSolInstructions(owner, lamports),
    suffix: wrappedBefore === 0n ? [createCloseAccountInstruction(nativeSolAta(owner), owner, owner)] : [],
  };
}

/**
 * The one SystemProgram transfer a deposit may carry: the signer moving its own SOL into its own wSOL account (the wrap
 * above). Anything else (a transfer to another wallet, the fee wallet included) is still a bare SOL transfer.
 */
export function isOwnSolWrapTransfer(ix: TransactionInstruction): boolean {
  if (!ix.programId.equals(SystemProgram.programId) || ix.data.length < 4 || ix.data.readUInt32LE(0) !== 2) return false;
  const [from, to] = ix.keys;
  return Boolean(from?.isSigner && to && to.pubkey.equals(nativeSolAta(from.pubkey)));
}

/**
 * SOL an input of `amount` needs on top of a step's own SOL need: the amount itself for native SOL, nothing for a token.
 * Used for the balance check before building and for the simulated SOL-debit cap.
 */
export const nativeSolSpend = (inputMint: string, amount: bigint) => (isNativeSolInput(inputMint) ? amount : 0n);

/** The input-balance check before building: SOL (amount + the step's SOL need) for native SOL, the token account otherwise. */
export function assertDepositInputBalance(input: { inputMint: string; amount: bigint; tokenBalance: bigint; walletLamports: bigint; solNeedLamports: bigint }) {
  if (isNativeSolInput(input.inputMint)) {
    const need = input.amount + input.solNeedLamports;
    if (input.walletLamports < need) {
      const sol = (lamports: bigint) => (Number(lamports) / 1e9).toFixed(4);
      throw new DexError("INSUFFICIENT_FUNDS", `Not enough SOL: this deposit uses ${sol(input.amount)} SOL plus about ${sol(input.solNeedLamports)} SOL for network fees, token accounts and the reserve, and your wallet has ${sol(input.walletLamports)} SOL. Lower the amount or add about ${sol(need - input.walletLamports)} SOL.`);
    }
    return;
  }
  if (input.tokenBalance < input.amount) {
    throw new DexError("INSUFFICIENT_FUNDS", `Your wallet holds ${input.tokenBalance} raw units of the input token but this deposit needs ${input.amount}. Lower the amount or add more.`);
  }
}

/**
 * After simulation, the input account may fall by at most the requested amount. For native SOL the input account is the
 * wallet's wSOL: it must not fall at all (the deposit spends only what it wrapped; the SOL side is capped by the debit
 * check through `nativeSolSpend`).
 */
export function assertSimulatedInputSpend(input: { inputMint: string; amount: bigint; before: bigint; after: bigint; what: string }) {
  const allowed = isNativeSolInput(input.inputMint) ? 0n : input.amount;
  if (input.before - input.after > allowed) throw new DexError("UPSTREAM", `The ${input.what} simulation spends more of your token than requested, so nothing was sent.`);
}
