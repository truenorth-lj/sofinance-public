import { ASSOCIATED_TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync, TOKEN_2022_PROGRAM_ID } from "@solana/spl-token";
import { PublicKey, SystemProgram, TransactionInstruction, type AccountMeta } from "@solana/web3.js";
import { ORCA_WHIRLPOOL_PROGRAM_ID } from "./constants";

/**
 * Hand-built Orca Whirlpool instructions (no Orca SDK). Discriminators, argument encodings and account orders follow
 * the program's generated client (`orca-so/whirlpools` `ts-sdk/client/src/generated/instructions`, v2 instructions):
 *   open_position_with_token_extensions, increase_liquidity_v2, decrease_liquidity_v2, update_fees_and_rewards,
 *   collect_fees_v2, close_position_with_token_extensions.
 * The position NFT is a Token-2022 mint created by `open_position_with_token_extensions` (no Metaplex metadata), held
 * in the owner's Token-2022 associated token account. `remainingAccountsInfo` is always `None`: no pool mint here may
 * carry an active transfer hook (the adapter refuses those before building). Nothing here signs or sends.
 */

/** sha256("global:<name>")[0..8], as the generated client declares them. */
export const ORCA_IX_DISCRIMINATOR = Object.freeze({
  openPositionWithTokenExtensions: Uint8Array.from([212, 47, 95, 92, 114, 102, 131, 250]),
  increaseLiquidityV2: Uint8Array.from([133, 29, 89, 223, 69, 238, 176, 10]),
  decreaseLiquidityV2: Uint8Array.from([58, 127, 188, 62, 79, 82, 196, 96]),
  updateFeesAndRewards: Uint8Array.from([154, 230, 250, 13, 236, 209, 75, 223]),
  collectFeesV2: Uint8Array.from([207, 117, 95, 191, 229, 180, 226, 15]),
  closePositionWithTokenExtensions: Uint8Array.from([1, 182, 135, 59, 155, 25, 99, 223]),
});

export const MEMO_PROGRAM_ID = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");
/** Fixed metadata update authority the program checks on `open_position_with_token_extensions`. */
export const ORCA_POSITION_METADATA_UPDATE_AUTH = new PublicKey("3axbTs2z5GBy6usVbNVoqEgZMng3vZvMnAoX29BFfwhr");
const PROGRAM = new PublicKey(ORCA_WHIRLPOOL_PROGRAM_ID);
const U64_MAX = (1n << 64n) - 1n;
const U128_MAX = (1n << 128n) - 1n;

const meta = (pubkey: PublicKey, isWritable: boolean, isSigner = false): AccountMeta => ({ pubkey, isWritable, isSigner });

function u64(value: bigint, what: string): Buffer {
  if (value < 0n || value > U64_MAX) throw new Error(`Orca ${what} is outside u64`);
  const out = Buffer.alloc(8);
  out.writeBigUInt64LE(value);
  return out;
}

function u128(value: bigint, what: string): Buffer {
  if (value < 0n || value > U128_MAX) throw new Error(`Orca ${what} is outside u128`);
  const out = Buffer.alloc(16);
  out.writeBigUInt64LE(value & U64_MAX, 0);
  out.writeBigUInt64LE(value >> 64n, 8);
  return out;
}

function i32(value: number, what: string): Buffer {
  if (!Number.isInteger(value) || value < -(2 ** 31) || value >= 2 ** 31) throw new Error(`Orca ${what} is not an i32`);
  const out = Buffer.alloc(4);
  out.writeInt32LE(value);
  return out;
}

/** Position PDA: ["position", position_mint]. */
export function orcaPositionPda(positionMint: PublicKey, programId = PROGRAM): PublicKey {
  return PublicKey.findProgramAddressSync([Buffer.from("position"), positionMint.toBuffer()], programId)[0];
}

/** The owner's Token-2022 associated token account holding the position NFT. */
export function orcaPositionTokenAccount(positionMint: PublicKey, owner: PublicKey): PublicKey {
  return getAssociatedTokenAddressSync(positionMint, owner, true, TOKEN_2022_PROGRAM_ID);
}

export type OrcaOpenPositionInput = {
  funder: PublicKey;
  owner: PublicKey;
  /** Fresh keypair (browser-held); signs as the new NFT mint. */
  positionMint: PublicKey;
  whirlpool: PublicKey;
  tickLowerIndex: number;
  tickUpperIndex: number;
};

export function orcaOpenPositionWithTokenExtensionsInstruction(input: OrcaOpenPositionInput): TransactionInstruction {
  const position = orcaPositionPda(input.positionMint);
  const positionTokenAccount = orcaPositionTokenAccount(input.positionMint, input.owner);
  return new TransactionInstruction({
    programId: PROGRAM,
    keys: [
      meta(input.funder, true, true),
      meta(input.owner, false),
      meta(position, true),
      meta(input.positionMint, true, true),
      meta(positionTokenAccount, true),
      meta(input.whirlpool, false),
      meta(TOKEN_2022_PROGRAM_ID, false),
      meta(SystemProgram.programId, false),
      meta(ASSOCIATED_TOKEN_PROGRAM_ID, false),
      meta(ORCA_POSITION_METADATA_UPDATE_AUTH, false),
    ],
    // with_token_metadata_extension = false: no on-chain name/URI on the NFT (less rent, nothing to update).
    data: Buffer.concat([Buffer.from(ORCA_IX_DISCRIMINATOR.openPositionWithTokenExtensions),
      i32(input.tickLowerIndex, "lower tick"), i32(input.tickUpperIndex, "upper tick"), Buffer.from([0])]),
  });
}

/** Accounts shared by increase_liquidity_v2 / decrease_liquidity_v2 (same order). */
export type OrcaModifyLiquidityAccounts = {
  whirlpool: PublicKey;
  tokenProgramA: PublicKey;
  tokenProgramB: PublicKey;
  positionAuthority: PublicKey;
  position: PublicKey;
  positionTokenAccount: PublicKey;
  tokenMintA: PublicKey;
  tokenMintB: PublicKey;
  tokenOwnerAccountA: PublicKey;
  tokenOwnerAccountB: PublicKey;
  tokenVaultA: PublicKey;
  tokenVaultB: PublicKey;
  tickArrayLower: PublicKey;
  tickArrayUpper: PublicKey;
};

function modifyLiquidityKeys(a: OrcaModifyLiquidityAccounts): AccountMeta[] {
  return [
    meta(a.whirlpool, true), meta(a.tokenProgramA, false), meta(a.tokenProgramB, false), meta(MEMO_PROGRAM_ID, false),
    meta(a.positionAuthority, false, true), meta(a.position, true), meta(a.positionTokenAccount, false),
    meta(a.tokenMintA, false), meta(a.tokenMintB, false), meta(a.tokenOwnerAccountA, true), meta(a.tokenOwnerAccountB, true),
    meta(a.tokenVaultA, true), meta(a.tokenVaultB, true), meta(a.tickArrayLower, true), meta(a.tickArrayUpper, true),
  ];
}

/** Option<RemainingAccountsInfo> = None. */
const NO_REMAINING_ACCOUNTS = Buffer.from([0]);

export function orcaIncreaseLiquidityV2Instruction(accounts: OrcaModifyLiquidityAccounts, args: { liquidity: bigint; tokenMaxA: bigint; tokenMaxB: bigint }): TransactionInstruction {
  if (args.liquidity <= 0n) throw new Error("Orca increase needs liquidity above zero");
  return new TransactionInstruction({
    programId: PROGRAM,
    keys: modifyLiquidityKeys(accounts),
    data: Buffer.concat([Buffer.from(ORCA_IX_DISCRIMINATOR.increaseLiquidityV2), u128(args.liquidity, "liquidity"),
      u64(args.tokenMaxA, "token max A"), u64(args.tokenMaxB, "token max B"), NO_REMAINING_ACCOUNTS]),
  });
}

export function orcaDecreaseLiquidityV2Instruction(accounts: OrcaModifyLiquidityAccounts, args: { liquidity: bigint; tokenMinA: bigint; tokenMinB: bigint }): TransactionInstruction {
  if (args.liquidity <= 0n) throw new Error("Orca decrease needs liquidity above zero");
  return new TransactionInstruction({
    programId: PROGRAM,
    keys: modifyLiquidityKeys(accounts),
    data: Buffer.concat([Buffer.from(ORCA_IX_DISCRIMINATOR.decreaseLiquidityV2), u128(args.liquidity, "liquidity"),
      u64(args.tokenMinA, "token min A"), u64(args.tokenMinB, "token min B"), NO_REMAINING_ACCOUNTS]),
  });
}

/** Refreshes the position's fee checkpoint (needed before collect when it holds liquidity). */
export function orcaUpdateFeesAndRewardsInstruction(a: { whirlpool: PublicKey; position: PublicKey; tickArrayLower: PublicKey; tickArrayUpper: PublicKey }): TransactionInstruction {
  return new TransactionInstruction({
    programId: PROGRAM,
    keys: [meta(a.whirlpool, true), meta(a.position, true), meta(a.tickArrayLower, false), meta(a.tickArrayUpper, false)],
    data: Buffer.from(ORCA_IX_DISCRIMINATOR.updateFeesAndRewards),
  });
}

export type OrcaCollectFeesAccounts = Omit<OrcaModifyLiquidityAccounts, "tickArrayLower" | "tickArrayUpper">;

export function orcaCollectFeesV2Instruction(a: OrcaCollectFeesAccounts): TransactionInstruction {
  return new TransactionInstruction({
    programId: PROGRAM,
    keys: [
      meta(a.whirlpool, false), meta(a.positionAuthority, false, true), meta(a.position, true), meta(a.positionTokenAccount, false),
      meta(a.tokenMintA, false), meta(a.tokenMintB, false), meta(a.tokenOwnerAccountA, true), meta(a.tokenVaultA, true),
      meta(a.tokenOwnerAccountB, true), meta(a.tokenVaultB, true), meta(a.tokenProgramA, false), meta(a.tokenProgramB, false),
      meta(MEMO_PROGRAM_ID, false),
    ],
    data: Buffer.concat([Buffer.from(ORCA_IX_DISCRIMINATOR.collectFeesV2), NO_REMAINING_ACCOUNTS]),
  });
}

/** Closes an empty position (no liquidity, no fees or rewards owed): burns the NFT, rent to `receiver`. */
export function orcaClosePositionWithTokenExtensionsInstruction(a: { positionAuthority: PublicKey; receiver: PublicKey; positionMint: PublicKey }): TransactionInstruction {
  return new TransactionInstruction({
    programId: PROGRAM,
    keys: [
      meta(a.positionAuthority, false, true), meta(a.receiver, true), meta(orcaPositionPda(a.positionMint), true),
      meta(a.positionMint, true), meta(orcaPositionTokenAccount(a.positionMint, a.positionAuthority), true), meta(TOKEN_2022_PROGRAM_ID, false),
    ],
    data: Buffer.from(ORCA_IX_DISCRIMINATOR.closePositionWithTokenExtensions),
  });
}
