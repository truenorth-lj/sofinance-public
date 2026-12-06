import { MIN_SOL_LAMPORTS } from "@sofinance/engine/ids";

/**
 * Base fee per signature. Same value as `SIGNATURE_LAMPORTS` in solana-step.server.ts, kept here so the Add Max helper
 * and the server's SOL need can share one sum without importing server-only code into the browser.
 */
export const ADD_SIGNATURE_LAMPORTS = 5_000n;

/**
 * Conservative rent for one temporary swap ATA (the historic 165-byte exemption). Above the current 195-byte
 * max-size exemption, so the Max control stays inside the server's allowance if rent ticks up a little.
 */
export const ADD_TEMP_ACCOUNT_RENT_LAMPORTS = 2_039_280n;

/** Two temporary swap accounts: the same count `depositIntermediateRentAllowance` reserves, at the conservative rent. */
export const ADD_DEFAULT_ALLOWANCE_LAMPORTS = 2n * ADD_TEMP_ACCOUNT_RENT_LAMPORTS;

/**
 * SOL an Add needs in the wallet besides the deposit itself: the new token accounts' rent and the temporary swap
 * accounts (`allowanceLamports`), the base fee of one signature, and the reserve every check leaves in the wallet.
 */
export const addSolNeed = (allowanceLamports: bigint, reserveLamports: bigint = BigInt(MIN_SOL_LAMPORTS)): bigint =>
  allowanceLamports + ADD_SIGNATURE_LAMPORTS + reserveLamports;

/**
 * Lamports the native-SOL Add Max control may request: the wallet minus {@link addSolNeed}. Defaults to the
 * conservative two-account allowance so Max is not rejected before a quote is known. 0 when the wallet cannot
 * cover the reserve and fees.
 */
export const maxNativeSolAddLamports = (
  walletLamports: bigint,
  allowanceLamports: bigint = ADD_DEFAULT_ALLOWANCE_LAMPORTS,
  reserveLamports: bigint = BigInt(MIN_SOL_LAMPORTS),
): bigint => {
  const need = addSolNeed(allowanceLamports, reserveLamports);
  return walletLamports > need ? walletLamports - need : 0n;
};
