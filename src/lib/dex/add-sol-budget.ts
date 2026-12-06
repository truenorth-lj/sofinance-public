import { MIN_SOL_LAMPORTS } from "@sofinance/engine/ids";

/**
 * Base fee per signature. Same value as `SIGNATURE_LAMPORTS` in solana-step.server.ts, kept here so the Add Max helper
 * and the server's SOL need can share one sum without importing server-only code into the browser.
 */
export const ADD_SIGNATURE_LAMPORTS = 5_000n;

/**
 * Classic 165-byte associated-token-account rent exemption (a historic figure). This is not a 195-byte
 * exemption — today's live rent for `maxAssociatedTokenAccountSpace()` (195 bytes) is lower, and 2,039,280 is simply
 * the 165-byte number, not a ceiling above the larger account.
 */
export const CLASSIC_165_BYTE_ATA_RENT_LAMPORTS = 2_039_280n;

/**
 * Extra lamports withheld per new or temporary ATA when live rent is not available. Together with the classic
 * 165-byte figure this is a safety ceiling, so Max stays inside the server's
 * `getMinimumBalanceForRentExemption(maxAssociatedTokenAccountSpace())` need if rent rises toward (or a little past)
 * that historic rate for max-size accounts.
 */
export const ADD_TEMP_ACCOUNT_RENT_SAFETY_MARGIN_LAMPORTS = 500_000n;

/**
 * Rent withheld for one temporary swap ATA or one newly created pool-token ATA when no live exemption is on hand:
 * the classic 165-byte figure plus {@link ADD_TEMP_ACCOUNT_RENT_SAFETY_MARGIN_LAMPORTS}.
 */
export const ADD_TEMP_ACCOUNT_RENT_LAMPORTS = CLASSIC_165_BYTE_ATA_RENT_LAMPORTS + ADD_TEMP_ACCOUNT_RENT_SAFETY_MARGIN_LAMPORTS;

/** Two temporary swap accounts: the same count `depositIntermediateRentAllowance` reserves, at the client rent. */
export const ADD_DEFAULT_ALLOWANCE_LAMPORTS = 2n * ADD_TEMP_ACCOUNT_RENT_LAMPORTS;

/**
 * Rent for one add ATA. Pass the live `getMinimumBalanceForRentExemption` result when an RPC has already answered;
 * otherwise the safety ceiling {@link ADD_TEMP_ACCOUNT_RENT_LAMPORTS}.
 */
export const addAccountRentLamports = (exemptionLamports?: bigint | null): bigint =>
  exemptionLamports ?? ADD_TEMP_ACCOUNT_RENT_LAMPORTS;

/** Live rent-exemption for one account of `space` bytes, from an RPC connection. */
export async function addAccountRentLamportsFromConnection(
  connection: { getMinimumBalanceForRentExemption: (space: number, commitment?: "confirmed") => Promise<number> },
  space: number,
): Promise<bigint> {
  return BigInt(await connection.getMinimumBalanceForRentExemption(space, "confirmed"));
}

/**
 * Rent for pool-token ATAs the add will create: one {@link addAccountRentLamports} per pool mint that has no
 * existing token account in the wallet, matching the server's `sumRent(created)` / `ataRent` term.
 */
export function missingPoolAtaRentLamports(
  poolMints: readonly string[],
  assets: readonly { kind: string; mint: string; account?: string | null }[],
  rentPerAta: bigint = ADD_TEMP_ACCOUNT_RENT_LAMPORTS,
): bigint {
  const held = new Set(assets.filter((asset) => asset.kind === "token" && asset.account).map((asset) => asset.mint));
  let rent = 0n;
  for (const mint of poolMints) {
    if (!held.has(mint)) rent += rentPerAta;
  }
  return rent;
}

/** Max allowance: two temporary swap ATAs plus any missing pool-token ATAs, at `rentPerAta` each. */
export function addMaxAllowanceLamports(
  poolMints: readonly string[],
  assets: readonly { kind: string; mint: string; account?: string | null }[],
  rentPerAta: bigint = ADD_TEMP_ACCOUNT_RENT_LAMPORTS,
): bigint {
  return 2n * rentPerAta + missingPoolAtaRentLamports(poolMints, assets, rentPerAta);
}

/**
 * SOL an Add needs in the wallet besides the deposit itself: the new token accounts' rent and the temporary swap
 * accounts (`allowanceLamports`), the base fee of one signature, and the reserve every check leaves in the wallet.
 */
export const addSolNeed = (allowanceLamports: bigint, reserveLamports: bigint = BigInt(MIN_SOL_LAMPORTS)): bigint =>
  allowanceLamports + ADD_SIGNATURE_LAMPORTS + reserveLamports;

/**
 * Lamports the native-SOL Add Max control may request: the wallet minus {@link addSolNeed}. Defaults to the
 * two-account safety-ceiling allowance so Max is not rejected before a quote is known. 0 when the wallet cannot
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
