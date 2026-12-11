import "@/lib/engine-host";
import "server-only";
import { PublicKey } from "@solana/web3.js";
import { readOpenPoolState } from "@sofinance/engine/protocols/raydium/flows/open-state";
import { simulateAndVerifyOpenTransaction } from "@sofinance/engine/protocols/raydium/flows/open-simulation";
import type { ValidateSignedOpen } from "../open-submit";

/** Protocol admission and simulation only; the common sender keeps the signature checks, expiry and broadcast. */
export const validateRaydiumSignedOpen: ValidateSignedOpen = async ({ transaction, wallet: walletAddress, summary, prepared }, connection) => {
  const [height, state] = await Promise.all([
    connection.getBlockHeight("confirmed"),
    readOpenPoolState(walletAddress, {
      poolId: summary.poolId,
      inputMint: summary.inputMint,
      inputKind: summary.inputKind,
    }, connection),
  ]);
  if (height > summary.lastValidBlockHeight) throw new Error("Transaction blockhash expired");
  if (state.paused || state.frozen || state.transferFee || state.unsupportedExtensions.length ||
    !state.sufficientSol || state.poolId !== summary.poolId ||
    state.inputMint !== summary.inputMint || state.inputKind !== summary.inputKind ||
    state.balances.input !== summary.startingBalances.input ||
    state.balances.a !== summary.startingBalances.a ||
    state.balances.b !== summary.startingBalances.b) {
    throw new Error("Pool, wallet balance, or asset flags have changed since preparation");
  }
  await simulateAndVerifyOpenTransaction({
    connection, transaction, wallet: new PublicKey(walletAddress), state, nftMint: new PublicKey(summary.nftMint),
    tickLower: summary.tickLower, tickUpper: summary.tickUpper,
    requested: BigInt(summary.quote.requested),
    expectedLiquidity: BigInt(summary.quote.liquidity),
    maxSolDebitLamports: BigInt(summary.maxSolDebitLamports),
    sigVerify: true,
    prepared,
  });
};
