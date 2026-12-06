/**
 * Byreal CLMM (program `REALQq…`, a Raydium CLMM fork). One allowlisted pool for now:
 * SPCX/SPCXx `7u3Sxhz2…`. Transaction building stays in this module; it does not call
 * the Raydium program or the Byreal REST API.
 */

export const BYREAL_CLMM_PROGRAM_ID = "REALQqNEomY6cQGZJUGwywTBD2UmDT32rZcNnfxQ5N2";

/** Jupiter's DEX filter label for this venue (`dexes=Byreal`). */
export const BYREAL_JUPITER_DEX = "Byreal";

export const BYREAL_TICK_ARRAY_SIZE = 60;
/** Default bitmap covers `tickSpacing * TICK_ARRAY_SIZE * BITMAP_SIZE` on each side of 0. */
export const BYREAL_TICK_ARRAY_BITMAP_SIZE = 512;
export const BYREAL_MIN_TICK = -443_636;
export const BYREAL_MAX_TICK = 443_636;

/** Trade fee and the protocol/fund cut are both parts per million (Raydium `FEE_RATE_DENOMINATOR`). */
export const BYREAL_FEE_RATE_DENOMINATOR = 1_000_000;

/** `PersonalPositionState::LEN` including the 8-byte discriminator. */
export const BYREAL_PERSONAL_POSITION_LEN = 281;
/**
 * `DynTickArrayState::FIRST_CREATE_LEN`: 8-byte discriminator + packed header (208) + one `TickState` (168).
 * A newly created tick array is this long; later growth is the program's, not ours.
 */
export const BYREAL_TICK_ARRAY_FIRST_LEN = 384;
/** One `TickState`. A dynamic tick array grows by this many bytes when a tick is first used. */
export const BYREAL_TICK_STATE_LEN = 168;
/** sha256("account:DynTickArrayState")[0..8]. */
export const BYREAL_DYN_TICK_ARRAY_DISCRIMINATOR = Uint8Array.from([106, 139, 152, 36, 117, 153, 184, 56]);
/** sha256("account:TickArrayState")[0..8]: the older fixed layout (all 60 ticks stored). */
export const BYREAL_FIXED_TICK_ARRAY_DISCRIMINATOR = Uint8Array.from([192, 155, 85, 205, 49, 249, 129, 42]);
/** Fixed layout: discriminator, pool id (32), start index (i32), then 60 `TickState`. */
export const BYREAL_FIXED_TICK_ARRAY_TICKS_AT = 44;
/** Dynamic layout: the stored `TickState`s start after discriminator + 208-byte header. */
export const BYREAL_DYN_TICK_ARRAY_TICKS_AT = 216;
/** Byte offset of `tick_offset_index` (discriminator + pool id + start index + padding). */
export const BYREAL_DYN_TICK_OFFSET_AT = 48;
export const BYREAL_DYN_TICK_OFFSET_LEN = 60;
export const BYREAL_POOL_ACCOUNT_LEN = 1544;

export const BYREAL_POOL_DISCRIMINATOR = Uint8Array.from([247, 237, 227, 245, 215, 195, 222, 70]);
export const BYREAL_POSITION_DISCRIMINATOR = Uint8Array.from([70, 111, 150, 126, 230, 15, 25, 117]);
export const BYREAL_AMM_CONFIG_DISCRIMINATOR = Uint8Array.from([218, 244, 33, 104, 203, 203, 43, 111]);

/** sha256("global:<name>")[0..8], matching the published IDL. */
export const BYREAL_IX = {
  openPositionWithToken22Nft: Uint8Array.from([77, 255, 174, 82, 125, 29, 201, 46]),
  increaseLiquidityV2: Uint8Array.from([133, 29, 89, 223, 69, 238, 176, 10]),
  decreaseLiquidityV2: Uint8Array.from([58, 127, 188, 62, 79, 82, 196, 96]),
  closePosition: Uint8Array.from([123, 134, 81, 0, 49, 68, 98, 98]),
} as const;

/**
 * The one Byreal pool SoFinance builds for. Mint order is the pool's token0 / token1
 * (SPCX, then SPCXx). Both are Token-2022.
 */
export const BYREAL_ALLOWLISTED_POOLS = [
  Object.freeze({
    poolAddress: "7u3Sxhz2dpBTk7P9fgsnTeHA1rv2Es5R5rewaW7iNJnN",
    mintA: "SPCXxcqXj6e5dJDVNovHN8744zkbhM2bYudU45BimGb",
    mintB: "Xs3oZwbHvqis4NYcf4YKWmEia2eC84wSiVrcYcTqpH8",
    symbolA: "SPCX",
    symbolB: "SPCXx",
    nameA: "SpaceX - Backpack Securities",
    nameB: "SpaceX xStock",
    decimalsA: 6,
    decimalsB: 8,
    baseSymbol: "SPCX",
    wrappedSymbol: "SPCXx",
    plainSymbol: "SPCX",
    wrapKind: "suffix-x" as const,
  }),
] as const;

export type ByrealAllowlistedPool = (typeof BYREAL_ALLOWLISTED_POOLS)[number];

export function byrealAllowlistedPool(poolAddress: string): ByrealAllowlistedPool | null {
  return BYREAL_ALLOWLISTED_POOLS.find((pool) => pool.poolAddress === poolAddress) ?? null;
}
