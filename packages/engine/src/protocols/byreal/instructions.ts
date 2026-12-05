import { PublicKey, SystemProgram, TransactionInstruction } from "@solana/web3.js";
import { ASSOCIATED_TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { BYREAL_CLMM_PROGRAM_ID, BYREAL_IX } from "./constants";
import {
  byrealBitmapExtensionPda, byrealPersonalPositionPda, byrealProtocolPositionPda, byrealTickArrayNeedsExtension,
  byrealTickArrayPda, byrealTickArrayStartIndex,
} from "./pda";

/**
 * Hand-built Byreal instructions. Account order follows the Accounts structs.
 * Open argument order is the deployed program's (ticks and tick-array starts,
 * then liquidity and the two amount caps). Increase and decrease lead with
 * liquidity. `base_flag` is Anchor `Option<bool>`: 0 = None.
 */

const PROGRAM = new PublicKey(BYREAL_CLMM_PROGRAM_ID);
const RENT = new PublicKey("SysvarRent111111111111111111111111111111111");
const MEMO = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");

const key = (pubkey: PublicKey, isWritable: boolean, isSigner = false) => ({ pubkey, isSigner, isWritable });

function u64(value: bigint): Buffer {
  if (value < 0n || value > 0xffff_ffff_ffff_ffffn) throw new Error("Byreal amount is outside u64");
  const out = Buffer.alloc(8);
  out.writeBigUInt64LE(value, 0);
  return out;
}

function u128(value: bigint): Buffer {
  if (value < 0n || value >= 1n << 128n) throw new Error("Byreal liquidity is outside u128");
  const out = Buffer.alloc(16);
  out.writeBigUInt64LE(value & 0xffff_ffff_ffff_ffffn, 0);
  out.writeBigUInt64LE(value >> 64n, 8);
  return out;
}

function i32(value: number): Buffer {
  const out = Buffer.alloc(4);
  out.writeInt32LE(value, 0);
  return out;
}

/** Anchor `Option<bool>`: None. Callers pass an explicit liquidity, so the flag stays unset. */
function optionNone(): Buffer {
  return Buffer.from([0]);
}

export type ByrealLiquidityAccounts = {
  pool: PublicKey;
  owner: PublicKey;
  nftMint: PublicKey;
  nftAccount: PublicKey;
  tickLower: number;
  tickUpper: number;
  tickSpacing: number;
  tokenAccount0: PublicKey;
  tokenAccount1: PublicKey;
  vault0: PublicKey;
  vault1: PublicKey;
  mint0: PublicKey;
  mint1: PublicKey;
};

function tickArrays(pool: PublicKey, tickLower: number, tickUpper: number, tickSpacing: number) {
  const lowerStart = byrealTickArrayStartIndex(tickLower, tickSpacing);
  const upperStart = byrealTickArrayStartIndex(tickUpper, tickSpacing);
  const lower = byrealTickArrayPda(pool, lowerStart);
  const upper = byrealTickArrayPda(pool, upperStart);
  const needsExtension = byrealTickArrayNeedsExtension(lowerStart, tickSpacing) || byrealTickArrayNeedsExtension(upperStart, tickSpacing);
  return { lower, upper, lowerStart, upperStart, extension: needsExtension ? byrealBitmapExtensionPda(pool) : null };
}

function withExtension(keys: TransactionInstruction["keys"], extension: PublicKey | null): TransactionInstruction["keys"] {
  return extension ? [...keys, key(extension, true)] : keys;
}

export function byrealOpenPositionInstruction(accounts: ByrealLiquidityAccounts, input: {
  liquidity?: bigint; amount0Max?: bigint; amount1Max?: bigint; withMetadata?: boolean;
}): TransactionInstruction {
  const { pool, owner, nftMint } = accounts;
  const arrays = tickArrays(pool, accounts.tickLower, accounts.tickUpper, accounts.tickSpacing);
  const data = Buffer.concat([
    Buffer.from(BYREAL_IX.openPositionWithToken22Nft),
    i32(accounts.tickLower),
    i32(accounts.tickUpper),
    i32(arrays.lowerStart),
    i32(arrays.upperStart),
    u128(input.liquidity ?? 0n),
    u64(input.amount0Max ?? 0n),
    u64(input.amount1Max ?? 0n),
    Buffer.from([input.withMetadata ? 1 : 0]),
    optionNone(),
  ]);
  const keys = [
    key(owner, true, true),
    key(owner, false),
    key(nftMint, true, true),
    key(accounts.nftAccount, true),
    key(pool, true),
    key(byrealProtocolPositionPda(pool, accounts.tickLower, accounts.tickUpper), false),
    key(arrays.lower, true),
    key(arrays.upper, true),
    key(byrealPersonalPositionPda(nftMint), true),
    key(accounts.tokenAccount0, true),
    key(accounts.tokenAccount1, true),
    key(accounts.vault0, true),
    key(accounts.vault1, true),
    key(RENT, false),
    key(SystemProgram.programId, false),
    key(TOKEN_PROGRAM_ID, false),
    key(ASSOCIATED_TOKEN_PROGRAM_ID, false),
    key(TOKEN_2022_PROGRAM_ID, false),
    key(accounts.mint0, false),
    key(accounts.mint1, false),
  ];
  return new TransactionInstruction({ programId: PROGRAM, keys: withExtension(keys, arrays.extension), data });
}

export function byrealIncreaseLiquidityInstruction(accounts: ByrealLiquidityAccounts, input: {
  liquidity: bigint; amount0Max: bigint; amount1Max: bigint;
}): TransactionInstruction {
  const arrays = tickArrays(accounts.pool, accounts.tickLower, accounts.tickUpper, accounts.tickSpacing);
  const data = Buffer.concat([
    Buffer.from(BYREAL_IX.increaseLiquidityV2),
    u128(input.liquidity),
    u64(input.amount0Max),
    u64(input.amount1Max),
    optionNone(),
  ]);
  const keys = [
    key(accounts.owner, false, true),
    key(accounts.nftAccount, false),
    key(accounts.pool, true),
    key(byrealProtocolPositionPda(accounts.pool, accounts.tickLower, accounts.tickUpper), false),
    key(byrealPersonalPositionPda(accounts.nftMint), true),
    key(arrays.lower, true),
    key(arrays.upper, true),
    key(accounts.tokenAccount0, true),
    key(accounts.tokenAccount1, true),
    key(accounts.vault0, true),
    key(accounts.vault1, true),
    key(TOKEN_PROGRAM_ID, false),
    key(TOKEN_2022_PROGRAM_ID, false),
    key(accounts.mint0, false),
    key(accounts.mint1, false),
  ];
  return new TransactionInstruction({ programId: PROGRAM, keys: withExtension(keys, arrays.extension), data });
}

export function byrealDecreaseLiquidityInstruction(accounts: ByrealLiquidityAccounts & {
  recipient0: PublicKey; recipient1: PublicKey;
}, input: { liquidity: bigint; amount0Min: bigint; amount1Min: bigint }): TransactionInstruction {
  const arrays = tickArrays(accounts.pool, accounts.tickLower, accounts.tickUpper, accounts.tickSpacing);
  const data = Buffer.concat([
    Buffer.from(BYREAL_IX.decreaseLiquidityV2),
    u128(input.liquidity),
    u64(input.amount0Min),
    u64(input.amount1Min),
  ]);
  const keys = [
    key(accounts.owner, false, true),
    key(accounts.nftAccount, false),
    key(byrealPersonalPositionPda(accounts.nftMint), true),
    key(accounts.pool, true),
    key(byrealProtocolPositionPda(accounts.pool, accounts.tickLower, accounts.tickUpper), false),
    key(accounts.vault0, true),
    key(accounts.vault1, true),
    key(arrays.lower, true),
    key(arrays.upper, true),
    key(accounts.recipient0, true),
    key(accounts.recipient1, true),
    key(TOKEN_PROGRAM_ID, false),
    key(TOKEN_2022_PROGRAM_ID, false),
    key(MEMO, false),
    key(accounts.mint0, false),
    key(accounts.mint1, false),
  ];
  return new TransactionInstruction({ programId: PROGRAM, keys: withExtension(keys, arrays.extension), data });
}

/** Burns the position NFT and closes the personal-position account. Liquidity and owed fees must already be zero. */
export function byrealClosePositionInstruction(input: {
  owner: PublicKey; nftMint: PublicKey; nftAccount: PublicKey; nftTokenProgram: PublicKey;
}): TransactionInstruction {
  return new TransactionInstruction({
    programId: PROGRAM,
    keys: [
      key(input.owner, true, true),
      key(input.nftMint, true),
      key(input.nftAccount, true),
      key(byrealPersonalPositionPda(input.nftMint), true),
      key(SystemProgram.programId, false),
      key(input.nftTokenProgram, false),
    ],
    data: Buffer.from(BYREAL_IX.closePosition),
  });
}
