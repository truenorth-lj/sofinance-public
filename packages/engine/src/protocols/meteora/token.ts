import type { AccountInfo } from "@solana/web3.js";
import { checkPoolMint, mintHasActiveTransferHook, poolMintTransferRestrictions, type PoolMintRestriction } from "../../token-safety";
import type { LbPairState } from "./accounts";
import { SPL_TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID } from "./constants";

/**
 * Token program selection and Token-2022 guards for Meteora DLMM pools (no SDK dependency). The RWA pools
 * (xStocks / Backpack) hold Token-2022 mints on both sides, so every instruction and ATA must use the program
 * the LbPair declares, and the open/add/withdraw paths must stop when a mint can no longer move freely.
 * Nothing here builds or signs transactions.
 */

/** Meteora names for the shared pool-mint guard (`token-safety.ts`); the same rules apply to every DEX. */
export type MeteoraMintRestriction = PoolMintRestriction;
export const meteoraMintHasTransferHook = mintHasActiveTransferHook;
export const meteoraMintRestrictions = poolMintTransferRestrictions;

/** LbPair `token_mint_x_program_flag` / `_y_`: 0 = SPL Token, 1 = Token-2022. Anything else is rejected. */
export function meteoraTokenProgramForFlag(flag: number): string {
  if (flag === 0) return SPL_TOKEN_PROGRAM_ID;
  if (flag === 1) return TOKEN_2022_PROGRAM_ID;
  throw new Error("Unknown Meteora token program flag");
}

export function meteoraPoolTokenPrograms(state: Pick<LbPairState, "tokenProgramFlagX" | "tokenProgramFlagY">) {
  return { tokenProgramX: meteoraTokenProgramForFlag(state.tokenProgramFlagX), tokenProgramY: meteoraTokenProgramForFlag(state.tokenProgramFlagY) };
}

/**
 * Decodes a pool mint read fresh from chain and checks it against the program the LbPair declares.
 * Throws if the account is missing or owned by a different program; returns the mint and its restrictions.
 */
export function checkMeteoraPoolMint(address: string, info: AccountInfo<Buffer> | null, expectedProgram: string) {
  if (!info) throw new Error("Meteora pool token mint does not exist");
  if (info.owner.toBase58() !== expectedProgram) throw new Error("Meteora pool token mint program does not match the pool");
  return checkPoolMint(address, info, expectedProgram);
}
