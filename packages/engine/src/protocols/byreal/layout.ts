import { PublicKey } from "@solana/web3.js";
import {
  BYREAL_AMM_CONFIG_DISCRIMINATOR, BYREAL_DYN_TICK_ARRAY_DISCRIMINATOR, BYREAL_DYN_TICK_ARRAY_TICKS_AT, BYREAL_DYN_TICK_OFFSET_AT, BYREAL_DYN_TICK_OFFSET_LEN,
  BYREAL_FIXED_TICK_ARRAY_DISCRIMINATOR, BYREAL_FIXED_TICK_ARRAY_TICKS_AT, BYREAL_TICK_ARRAY_SIZE,
  BYREAL_FEE_RATE_DENOMINATOR, BYREAL_PERSONAL_POSITION_LEN, BYREAL_POOL_ACCOUNT_LEN, BYREAL_POOL_DISCRIMINATOR,
  BYREAL_POSITION_DISCRIMINATOR, BYREAL_TICK_STATE_LEN,
} from "./constants";
import { byrealTickArrayStartIndex } from "./pda";

const discOf = (data: Uint8Array) => Buffer.from(data.subarray(0, 8));

function sameDisc(data: Uint8Array, expected: Uint8Array): boolean {
  return data.length >= 8 && discOf(data).equals(Buffer.from(expected));
}

export type ByrealPoolState = {
  ammConfig: string;
  mint0: string;
  mint1: string;
  vault0: string;
  vault1: string;
  observation: string;
  decimals0: number;
  decimals1: number;
  tickSpacing: number;
  liquidity: bigint;
  sqrtPriceX64: bigint;
  tickCurrent: number;
  feeGrowthGlobal0X64: bigint;
  feeGrowthGlobal1X64: bigint;
  protocolFeesToken0: bigint;
  protocolFeesToken1: bigint;
  /** 0 means the amm config's trade fee applies. Hundredths of a bip (10⁻⁶). */
  tradeFeeRate: number;
  /** Bit set = that operation is disabled (0 = open/increase, 1 = decrease). */
  status: number;
};

export type ByrealAmmConfig = {
  protocolFeeRate: number;
  tradeFeeRate: number;
  tickSpacing: number;
  fundFeeRate: number;
};

export type ByrealPersonalPosition = {
  nftMint: string;
  poolId: string;
  tickLower: number;
  tickUpper: number;
  liquidity: bigint;
  /** Fee growth inside the range when the fees owed were last settled (Q64.64, per unit of liquidity). */
  feeGrowthInside0LastX64: bigint;
  feeGrowthInside1LastX64: bigint;
  tokenFeesOwed0: bigint;
  tokenFeesOwed1: bigint;
  /** Sum of the three on-chain reward slots. Off-chain rewards are not in this account. */
  rewardOwed: bigint;
};

const u128 = (data: Buffer, offset: number) => data.readBigUInt64LE(offset) | (data.readBigUInt64LE(offset + 8) << 64n);
const key = (data: Buffer, offset: number) => new PublicKey(data.subarray(offset, offset + 32)).toBase58();

export function isByrealPoolAccount(data: Uint8Array): boolean {
  return data.length === BYREAL_POOL_ACCOUNT_LEN && sameDisc(data, BYREAL_POOL_DISCRIMINATOR);
}

export function isByrealPersonalPosition(data: Uint8Array): boolean {
  return data.length === BYREAL_PERSONAL_POSITION_LEN && sameDisc(data, BYREAL_POSITION_DISCRIMINATOR);
}

/**
 * Packed `PoolState` (bytemuck, plus the 8-byte discriminator). Offsets follow the Rust field order
 * and were checked against the live SPCX/SPCXx account.
 */
export function decodeByrealPool(data: Uint8Array): ByrealPoolState {
  if (!isByrealPoolAccount(data)) throw new Error("Not a Byreal pool account");
  const buf = Buffer.from(data);
  let o = 8;
  o += 1; // bump
  const ammConfig = key(buf, o); o += 32;
  o += 32; // owner
  const mint0 = key(buf, o); o += 32;
  const mint1 = key(buf, o); o += 32;
  const vault0 = key(buf, o); o += 32;
  const vault1 = key(buf, o); o += 32;
  const observation = key(buf, o); o += 32;
  const decimals0 = buf.readUInt8(o); o += 1;
  const decimals1 = buf.readUInt8(o); o += 1;
  const tickSpacing = buf.readUInt16LE(o); o += 2;
  const liquidity = u128(buf, o); o += 16;
  const sqrtPriceX64 = u128(buf, o); o += 16;
  const tickCurrent = buf.readInt32LE(o); o += 4;
  o += 4; // padding3 + padding4
  const feeGrowthGlobal0X64 = u128(buf, o); o += 16;
  const feeGrowthGlobal1X64 = u128(buf, o); o += 16;
  const protocolFeesToken0 = buf.readBigUInt64LE(o); o += 8;
  const protocolFeesToken1 = buf.readBigUInt64LE(o); o += 8;
  o += 16 * 4; // swap in/out accumulators
  const status = buf.readUInt8(o); o += 1;
  o += 3;
  const tradeFeeRate = buf.readUInt32LE(o);
  return {
    ammConfig, mint0, mint1, vault0, vault1, observation, decimals0, decimals1, tickSpacing, liquidity, sqrtPriceX64,
    tickCurrent, feeGrowthGlobal0X64, feeGrowthGlobal1X64, protocolFeesToken0, protocolFeesToken1, tradeFeeRate, status,
  };
}

/** Borsh `AmmConfig` after its discriminator. `protocolFeeRate` / `fundFeeRate` are shares of the trade fee. */
export function decodeByrealAmmConfig(data: Uint8Array): ByrealAmmConfig {
  if (!sameDisc(data, BYREAL_AMM_CONFIG_DISCRIMINATOR) || data.length < 8 + 1 + 2 + 32 + 4 + 4 + 2 + 4) {
    throw new Error("Not a Byreal amm config account");
  }
  const buf = Buffer.from(data);
  let o = 8 + 1 + 2 + 32;
  const protocolFeeRate = buf.readUInt32LE(o); o += 4;
  const tradeFeeRate = buf.readUInt32LE(o); o += 4;
  const tickSpacing = buf.readUInt16LE(o); o += 2;
  const fundFeeRate = buf.readUInt32LE(o);
  return { protocolFeeRate, tradeFeeRate, tickSpacing, fundFeeRate };
}

export function decodeByrealPersonalPosition(data: Uint8Array): ByrealPersonalPosition {
  if (!isByrealPersonalPosition(data)) throw new Error("Not a Byreal personal position");
  const buf = Buffer.from(data);
  let o = 8 + 1;
  const nftMint = key(buf, o); o += 32;
  const poolId = key(buf, o); o += 32;
  const tickLower = buf.readInt32LE(o); o += 4;
  const tickUpper = buf.readInt32LE(o); o += 4;
  const liquidity = u128(buf, o); o += 16;
  const feeGrowthInside0LastX64 = u128(buf, o); o += 16;
  const feeGrowthInside1LastX64 = u128(buf, o); o += 16;
  const tokenFeesOwed0 = buf.readBigUInt64LE(o); o += 8;
  const tokenFeesOwed1 = buf.readBigUInt64LE(o); o += 8;
  let rewardOwed = 0n;
  for (let i = 0; i < 3; i += 1) {
    o += 16;
    rewardOwed += buf.readBigUInt64LE(o);
    o += 8;
  }
  return { nftMint, poolId, tickLower, tickUpper, liquidity, feeGrowthInside0LastX64, feeGrowthInside1LastX64, tokenFeesOwed0, tokenFeesOwed1, rewardOwed };
}

/** Trade fee as a fraction (0.00005 = 0.5 bps). A pool rate of 0 uses the amm config. */
export function byrealTradeFeeFraction(poolTradeFeeRate: number, configTradeFeeRate: number): number | null {
  const rate = poolTradeFeeRate > 0 ? poolTradeFeeRate : configTradeFeeRate;
  if (!Number.isInteger(rate) || rate < 0 || rate > BYREAL_FEE_RATE_DENOMINATOR) return null;
  return rate / BYREAL_FEE_RATE_DENOMINATOR;
}

function isDynTickArray(data: Uint8Array): boolean {
  return data.length >= BYREAL_DYN_TICK_OFFSET_AT + BYREAL_DYN_TICK_OFFSET_LEN
    && Buffer.from(data.subarray(0, 8)).equals(Buffer.from(BYREAL_DYN_TICK_ARRAY_DISCRIMINATOR));
}

function dynTickAllocated(data: Uint8Array, start: number, tick: number, spacing: number): boolean {
  const offset = (tick - start) / spacing;
  if (!Number.isInteger(offset) || offset < 0 || offset >= BYREAL_DYN_TICK_OFFSET_LEN) return false;
  return data[BYREAL_DYN_TICK_OFFSET_AT + offset] !== 0;
}

export type ByrealTickArrayAccount = { data: Uint8Array | null; start: number; ticks: number[] };

/**
 * Rent parts for the ticks an open touches. A missing array is created at `FIRST_CREATE_LEN`
 * (header plus one tick). Each further new tick, and every new tick in an array that already
 * exists, adds one `TickState` (168 bytes, no account overhead). A fixed tick array is already
 * fully allocated, so it adds nothing.
 */
export function byrealTickStorageQuote(arrays: ByrealTickArrayAccount[], spacing: number): { missingArrays: number; growthBytes: number } {
  let missingArrays = 0;
  let growthBytes = 0;
  for (const array of arrays) {
    const here = array.ticks.filter((tick) => byrealTickArrayStartIndex(tick, spacing) === array.start);
    if (here.length === 0) continue;
    if (array.data === null) {
      missingArrays += 1;
      growthBytes += Math.max(0, here.length - 1) * BYREAL_TICK_STATE_LEN;
      continue;
    }
    if (!isDynTickArray(array.data)) continue;
    for (const tick of here) {
      if (!dynTickAllocated(array.data, array.start, tick, spacing)) growthBytes += BYREAL_TICK_STATE_LEN;
    }
  }
  return { missingArrays, growthBytes };
}

/** Share of the trade fee that stays with LPs. Null when the cuts are not a sane pair of rates. */
export function byrealLpFeeFraction(protocolFeeRate: number, fundFeeRate: number): number | null {
  if (!Number.isInteger(protocolFeeRate) || !Number.isInteger(fundFeeRate) || protocolFeeRate < 0 || fundFeeRate < 0) return null;
  const cut = protocolFeeRate + fundFeeRate;
  if (cut > BYREAL_FEE_RATE_DENOMINATOR) return null;
  return (BYREAL_FEE_RATE_DENOMINATOR - cut) / BYREAL_FEE_RATE_DENOMINATOR;
}

export type ByrealTickLiquidity = { tick: number; liquidityNet: bigint; liquidityGross: bigint };
export type ByrealTickArrayLiquidity = { poolId: string; startTickIndex: number; ticks: ByrealTickLiquidity[] };

const i128 = (data: Buffer, offset: number) => BigInt.asIntN(128, u128(data, offset));

/** `TickState` bytes 0..36: tick (i32), liquidity_net (i128), liquidity_gross (u128). */
function tickAt(buf: Buffer, offset: number): ByrealTickLiquidity {
  return { tick: buf.readInt32LE(offset), liquidityNet: i128(buf, offset + 4), liquidityGross: u128(buf, offset + 20) };
}

/**
 * Initialised ticks of one tick array account, for reading liquidity (never for building transactions).
 * Dynamic arrays store only the ticks in use (each carries its own index); fixed arrays store all 60.
 * Ticks with no gross liquidity are dropped. Any other discriminator, or a length that does not fit
 * the layout, throws.
 */
export function decodeByrealTickArrayLiquidity(data: Uint8Array): ByrealTickArrayLiquidity {
  const buf = Buffer.from(data);
  if (buf.length < 44) throw new Error("Not a Byreal tick array");
  const poolId = key(buf, 8);
  const startTickIndex = buf.readInt32LE(40);
  let first: number, count: number;
  if (isDynTickArray(buf)) {
    first = BYREAL_DYN_TICK_ARRAY_TICKS_AT;
    const bytes = buf.length - first;
    if (bytes < 0 || bytes % BYREAL_TICK_STATE_LEN !== 0) throw new Error("Byreal tick array length does not fit its layout");
    count = bytes / BYREAL_TICK_STATE_LEN;
  } else if (sameDisc(buf, BYREAL_FIXED_TICK_ARRAY_DISCRIMINATOR)) {
    first = BYREAL_FIXED_TICK_ARRAY_TICKS_AT;
    if (buf.length < first + BYREAL_TICK_ARRAY_SIZE * BYREAL_TICK_STATE_LEN) throw new Error("Byreal tick array length does not fit its layout");
    count = BYREAL_TICK_ARRAY_SIZE;
  } else {
    throw new Error("Not a Byreal tick array");
  }
  const ticks: ByrealTickLiquidity[] = [];
  for (let index = 0; index < count; index += 1) {
    const tick = tickAt(buf, first + index * BYREAL_TICK_STATE_LEN);
    if (tick.liquidityGross > 0n) ticks.push(tick);
  }
  return { poolId, startTickIndex, ticks };
}

export type ByrealTickFeeGrowth = { tick: number; feeGrowthOutside0X64: bigint; feeGrowthOutside1X64: bigint };

/**
 * The fee growth outside one initialised tick of a tick array account (`TickState` bytes 36..68: fee_growth_outside_0_x64 and
 * _1_x64), or null when the array does not hold that tick. Dynamic arrays store only the ticks in use, each with its own
 * index, so the tick is found by that index in both layouts. For reading fees owed, never for building transactions.
 */
export function decodeByrealTickFeeGrowth(data: Uint8Array, tick: number): ByrealTickFeeGrowth | null {
  const buf = Buffer.from(data);
  if (buf.length < 44) throw new Error("Not a Byreal tick array");
  let first: number, count: number;
  if (isDynTickArray(buf)) {
    first = BYREAL_DYN_TICK_ARRAY_TICKS_AT;
    const bytes = buf.length - first;
    if (bytes < 0 || bytes % BYREAL_TICK_STATE_LEN !== 0) throw new Error("Byreal tick array length does not fit its layout");
    count = bytes / BYREAL_TICK_STATE_LEN;
  } else if (sameDisc(buf, BYREAL_FIXED_TICK_ARRAY_DISCRIMINATOR)) {
    first = BYREAL_FIXED_TICK_ARRAY_TICKS_AT;
    if (buf.length < first + BYREAL_TICK_ARRAY_SIZE * BYREAL_TICK_STATE_LEN) throw new Error("Byreal tick array length does not fit its layout");
    count = BYREAL_TICK_ARRAY_SIZE;
  } else {
    throw new Error("Not a Byreal tick array");
  }
  for (let index = 0; index < count; index += 1) {
    const offset = first + index * BYREAL_TICK_STATE_LEN;
    if (buf.readInt32LE(offset) !== tick) continue;
    // A fixed array lists every slot; a slot that was never initialised has no liquidity and no growth to report.
    if (u128(buf, offset + 20) === 0n) return null;
    return { tick, feeGrowthOutside0X64: u128(buf, offset + 36), feeGrowthOutside1X64: u128(buf, offset + 52) };
  }
  return null;
}
