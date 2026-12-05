import { PublicKey } from "@solana/web3.js";
import {
  BYREAL_CLMM_PROGRAM_ID, BYREAL_MAX_TICK, BYREAL_MIN_TICK, BYREAL_TICK_ARRAY_BITMAP_SIZE, BYREAL_TICK_ARRAY_SIZE,
} from "./constants";

const PROGRAM = new PublicKey(BYREAL_CLMM_PROGRAM_ID);

function i32Be(value: number): Buffer {
  const out = Buffer.alloc(4);
  out.writeInt32BE(value, 0);
  return out;
}

/** Floor-divide toward −∞, then scale back. Matches Byreal `get_array_start_index`. */
export function byrealTickArrayStartIndex(tick: number, tickSpacing: number): number {
  if (!Number.isInteger(tick) || !Number.isInteger(tickSpacing) || tickSpacing <= 0) throw new Error("Invalid Byreal tick spacing");
  if (tick < BYREAL_MIN_TICK || tick > BYREAL_MAX_TICK) throw new Error("Byreal tick index out of range");
  const span = tickSpacing * BYREAL_TICK_ARRAY_SIZE;
  return Math.floor(tick / span) * span;
}

/** Start indexes the default bitmap can mark. Outside this, the bitmap extension account is required. */
export function byrealDefaultBitmapBoundary(tickSpacing: number): number {
  return tickSpacing * BYREAL_TICK_ARRAY_SIZE * BYREAL_TICK_ARRAY_BITMAP_SIZE;
}

export function byrealTickArrayNeedsExtension(startIndex: number, tickSpacing: number): boolean {
  const boundary = byrealDefaultBitmapBoundary(tickSpacing);
  return startIndex >= boundary || startIndex < -boundary;
}

export function byrealPersonalPositionPda(nftMint: PublicKey, programId = PROGRAM): PublicKey {
  return PublicKey.findProgramAddressSync([Buffer.from("position"), nftMint.toBuffer()], programId)[0];
}

/** Historical Raydium protocol-position PDA. Byreal keeps the account unchecked; the seed is the compatibility address. */
export function byrealProtocolPositionPda(pool: PublicKey, tickLower: number, tickUpper: number, programId = PROGRAM): PublicKey {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("position"), pool.toBuffer(), i32Be(tickLower), i32Be(tickUpper)],
    programId,
  )[0];
}

export function byrealTickArrayPda(pool: PublicKey, startIndex: number, programId = PROGRAM): PublicKey {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("tick_array"), pool.toBuffer(), i32Be(startIndex)],
    programId,
  )[0];
}

export function byrealBitmapExtensionPda(pool: PublicKey, programId = PROGRAM): PublicKey {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("pool_tick_array_bitmap_extension"), pool.toBuffer()],
    programId,
  )[0];
}
