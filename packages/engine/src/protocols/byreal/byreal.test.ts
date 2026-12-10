import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Keypair, PublicKey } from "@solana/web3.js";
import { getPdaExBitmapAccount, getPdaPersonalPositionAddress, getPdaProtocolPositionAddress, getPdaTickArrayAddress } from "@raydium-io/raydium-sdk-v2";
import { describe, expect, it } from "vitest";
import { BYREAL_ALLOWLISTED_POOLS, BYREAL_CLMM_PROGRAM_ID, BYREAL_DYN_TICK_ARRAY_DISCRIMINATOR, BYREAL_DYN_TICK_OFFSET_AT, BYREAL_FIXED_TICK_ARRAY_DISCRIMINATOR, BYREAL_IX, BYREAL_MAX_TICK, BYREAL_MIN_TICK, BYREAL_PERSONAL_POSITION_LEN, BYREAL_POSITION_DISCRIMINATOR, BYREAL_TICK_STATE_LEN } from "./constants";
import { byrealAmountsForLiquidity, byrealAmountsWithinPriceBand, byrealLiquidityForAmounts, byrealLiquidityWithinPriceBand, byrealRangeSide, byrealSqrtPriceAtTick, byrealSqrtPriceBand } from "./amounts";
import {
  byrealClosePositionInstruction, byrealDecreaseLiquidityInstruction, byrealIncreaseLiquidityInstruction, byrealOpenPositionInstruction,
} from "./instructions";
import { byrealLpFeeFraction, byrealTickStorageQuote, byrealTradeFeeFraction, decodeByrealPersonalPosition, decodeByrealPool, decodeByrealTickArrayLiquidity, decodeByrealTickFeeGrowth } from "./layout";
import {
  byrealBitmapExtensionPda, byrealDefaultBitmapBoundary, byrealPersonalPositionPda, byrealProtocolPositionPda, byrealTickArrayNeedsExtension,
  byrealTickArrayPda, byrealTickArrayStartIndex,
} from "./pda";

const PROGRAM = new PublicKey(BYREAL_CLMM_PROGRAM_ID);
const POOL = new PublicKey(BYREAL_ALLOWLISTED_POOLS[0]!.poolAddress);
const here = dirname(fileURLToPath(import.meta.url));

function anchorDisc(name: string): Buffer {
  return createHash("sha256").update(`global:${name}`).digest().subarray(0, 8);
}

describe("Byreal PDAs", () => {
  it("matches the program's tick-array start index, including the negative and bound cases", () => {
    expect(byrealTickArrayStartIndex(120, 3)).toBe(0);
    expect(byrealTickArrayStartIndex(-120, 3)).toBe(-180);
    expect(byrealTickArrayStartIndex(BYREAL_MIN_TICK, 1)).toBe(-443_640);
    expect(byrealTickArrayStartIndex(BYREAL_MAX_TICK, 1)).toBe(443_580);
    expect(byrealTickArrayStartIndex(46_057, 1)).toBe(46_020);
  });

  it("derives the same addresses as the seed helpers when given the Byreal program", () => {
    const mint = Keypair.generate().publicKey;
    expect(byrealPersonalPositionPda(mint).equals(getPdaPersonalPositionAddress(PROGRAM, mint).publicKey)).toBe(true);
    expect(byrealTickArrayPda(POOL, 46_020).equals(getPdaTickArrayAddress(PROGRAM, POOL, 46_020).publicKey)).toBe(true);
    expect(byrealTickArrayPda(POOL, -180).equals(getPdaTickArrayAddress(PROGRAM, POOL, -180).publicKey)).toBe(true);
    // Byreal's protocol-position seed is big-endian. The Raydium helper is little-endian; the account is unchecked either way.
    expect(byrealProtocolPositionPda(POOL, -60, 60).equals(getPdaProtocolPositionAddress(PROGRAM, POOL, -60, 60).publicKey)).toBe(false);
    expect(byrealBitmapExtensionPda(POOL).equals(getPdaExBitmapAccount(PROGRAM, POOL).publicKey)).toBe(true);
  });

  it("requires the bitmap extension for the live SPCX tick, which sits past the default bitmap", () => {
    const start = byrealTickArrayStartIndex(46_057, 1);
    expect(byrealDefaultBitmapBoundary(1)).toBe(30_720);
    expect(byrealTickArrayNeedsExtension(start, 1)).toBe(true);
    expect(byrealTickArrayNeedsExtension(0, 1)).toBe(false);
    expect(byrealTickArrayNeedsExtension(-30_720, 1)).toBe(false);
    expect(byrealTickArrayNeedsExtension(-30_780, 1)).toBe(true);
  });
});

describe("Byreal instructions", () => {
  const owner = Keypair.generate().publicKey;
  const nft = Keypair.generate().publicKey;
  const accounts = {
    pool: POOL, owner, nftMint: nft, nftAccount: Keypair.generate().publicKey,
    tickLower: 46_020, tickUpper: 46_140, tickSpacing: 1,
    tokenAccount0: Keypair.generate().publicKey, tokenAccount1: Keypair.generate().publicKey,
    vault0: Keypair.generate().publicKey, vault1: Keypair.generate().publicKey,
    mint0: new PublicKey(BYREAL_ALLOWLISTED_POOLS[0]!.mintA), mint1: new PublicKey(BYREAL_ALLOWLISTED_POOLS[0]!.mintB),
  };

  it("uses the Anchor discriminators", () => {
    expect(Buffer.from(BYREAL_IX.openPositionWithToken22Nft).equals(anchorDisc("open_position_with_token22_nft"))).toBe(true);
    expect(Buffer.from(BYREAL_IX.increaseLiquidityV2).equals(anchorDisc("increase_liquidity_v2"))).toBe(true);
    expect(Buffer.from(BYREAL_IX.decreaseLiquidityV2).equals(anchorDisc("decrease_liquidity_v2"))).toBe(true);
    expect(Buffer.from(BYREAL_IX.closePosition).equals(anchorDisc("close_position"))).toBe(true);
  });

  it("encodes an empty open in the deployed argument order and appends the bitmap extension", () => {
    const ix = byrealOpenPositionInstruction(accounts, { withMetadata: false });
    expect(ix.programId.equals(PROGRAM)).toBe(true);
    expect(ix.keys).toHaveLength(21);
    expect(ix.keys[0]!.pubkey.equals(owner) && ix.keys[0]!.isSigner && ix.keys[0]!.isWritable).toBe(true);
    expect(ix.keys[2]!.pubkey.equals(nft) && ix.keys[2]!.isSigner).toBe(true);
    expect(ix.keys[8]!.pubkey.equals(byrealPersonalPositionPda(nft))).toBe(true);
    expect(ix.keys[20]!.pubkey.equals(byrealBitmapExtensionPda(POOL)) && ix.keys[20]!.isWritable).toBe(true);
    const data = Buffer.from(ix.data);
    expect(data.subarray(0, 8).equals(Buffer.from(BYREAL_IX.openPositionWithToken22Nft))).toBe(true);
    expect(data.readInt32LE(8)).toBe(46_020);
    expect(data.readInt32LE(12)).toBe(46_140);
    expect(data.readInt32LE(16)).toBe(46_020);
    expect(data.readInt32LE(20)).toBe(46_140);
    expect(data.readBigUInt64LE(24)).toBe(0n);
    expect(data.readBigUInt64LE(32)).toBe(0n);
    expect(data.readBigUInt64LE(40)).toBe(0n);
    expect(data.readBigUInt64LE(48)).toBe(0n);
    expect(data[56]).toBe(0);
    expect(data[57]).toBe(0);
    expect(data).toHaveLength(58);
  });

  it("sets with_metadata without adding an account", () => {
    const ix = byrealOpenPositionInstruction(accounts, { withMetadata: true });
    const data = Buffer.from(ix.data);
    expect(data[56]).toBe(1);
    expect(data[57]).toBe(0);
    expect(data).toHaveLength(58);
    expect(ix.keys).toHaveLength(21);
  });

  it("encodes increase, decrease and close", () => {
    const increase = byrealIncreaseLiquidityInstruction(accounts, { liquidity: 9n, amount0Max: 100n, amount1Max: 7n });
    expect(increase.keys[4]!.pubkey.equals(byrealPersonalPositionPda(nft))).toBe(true);
    expect(increase.data.readBigUInt64LE(8)).toBe(9n);
    expect(increase.data.readBigUInt64LE(24)).toBe(100n);
    expect(increase.data.readBigUInt64LE(32)).toBe(7n);
    expect(increase.data[40]).toBe(0);
    expect(increase.keys.at(-1)!.pubkey.equals(byrealBitmapExtensionPda(POOL))).toBe(true);

    const decrease = byrealDecreaseLiquidityInstruction(
      { ...accounts, recipient0: accounts.tokenAccount0, recipient1: accounts.tokenAccount1 },
      { liquidity: 4n, amount0Min: 1n, amount1Min: 2n },
    );
    expect(decrease.keys[2]!.pubkey.equals(byrealPersonalPositionPda(nft))).toBe(true);
    expect(decrease.keys[13]!.pubkey.toBase58()).toBe("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");
    expect(decrease.data.readBigUInt64LE(8)).toBe(4n);
    expect(decrease.data.readBigUInt64LE(24)).toBe(1n);
    expect(decrease.data).toHaveLength(40);

    const close = byrealClosePositionInstruction({
      owner, nftMint: nft, nftAccount: accounts.nftAccount, nftTokenProgram: new PublicKey("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"),
    });
    expect(close.keys).toHaveLength(6);
    expect(close.data).toHaveLength(8);
    expect(close.keys[3]!.pubkey.equals(byrealPersonalPositionPda(nft))).toBe(true);
  });

  it("omits the bitmap extension when both tick arrays sit inside the default bitmap", () => {
    const ix = byrealOpenPositionInstruction({ ...accounts, tickLower: -120, tickUpper: 60, tickSpacing: 1 }, {});
    expect(ix.keys).toHaveLength(20);
  });
});

describe("Byreal amount math", () => {
  it("uses Raydium tick 0 (2^64) and a one-sided range above the price", () => {
    expect(byrealSqrtPriceAtTick(0)).toBe(1n << 64n);
    const sqrt = byrealSqrtPriceAtTick(0);
    expect(byrealRangeSide(sqrt, 60, 120)).toBe("below");
    const liquidity = byrealLiquidityForAmounts(sqrt, 60, 120, 1_000_000n, 0n);
    expect(liquidity > 0n).toBe(true);
    const amounts = byrealAmountsForLiquidity(liquidity, sqrt, 60, 120, true);
    expect(amounts.amount1).toBe(0n);
    expect(amounts.amount0 >= 1_000_000n).toBe(true);
    const back = byrealLiquidityForAmounts(sqrt, 60, 120, amounts.amount0, amounts.amount1);
    expect(back >= liquidity).toBe(true);
  });

  it("returns both tokens for a range that contains the price", () => {
    const sqrt = byrealSqrtPriceAtTick(100);
    expect(byrealRangeSide(sqrt, 60, 180)).toBe("inside");
    const liquidity = byrealLiquidityForAmounts(sqrt, 60, 180, 5_000_000n, 5_000_000n);
    const rounded = byrealAmountsForLiquidity(liquidity, sqrt, 60, 180, false);
    expect(rounded.amount0 > 0n && rounded.amount1 > 0n).toBe(true);
    expect(rounded.amount0 <= 5_000_000n && rounded.amount1 <= 5_000_000n).toBe(true);
  });
});

describe("Byreal deposit sizing within a price band", () => {
  // A 10-tick range around the price (SPCX/SPCXx, 2026-12-10): a sub-tick move changes the token mix by percent.
  const sqrt = byrealSqrtPriceAtTick(46_055) + 123_456_789n;
  const [lower, upper] = [46_052, 46_062];
  const amounts = { a: 18_652n, b: 769_328n };

  it("the band is P × (1 ± t) in price, never narrower, and 0 bps is the price itself", () => {
    expect(byrealSqrtPriceBand(sqrt, 0)).toEqual({ low: sqrt, high: sqrt });
    const { low, high } = byrealSqrtPriceBand(sqrt, 1);
    expect(low * low * 10_000n <= sqrt * sqrt * 9_999n).toBe(true);
    expect(high * high * 10_000n >= sqrt * sqrt * 10_001n).toBe(true);
    expect(() => byrealSqrtPriceBand(sqrt, -1)).toThrow();
    expect(() => byrealSqrtPriceBand(sqrt, 0.5)).toThrow();
  });

  it("0 bps sizes exactly like the current-price math (open and add are unchanged)", () => {
    expect(byrealLiquidityWithinPriceBand(sqrt, lower, upper, amounts.a, amounts.b, 0)).toBe(byrealLiquidityForAmounts(sqrt, lower, upper, amounts.a, amounts.b));
    const liquidity = byrealLiquidityForAmounts(sqrt, lower, upper, amounts.a, amounts.b);
    expect(byrealAmountsWithinPriceBand(liquidity, sqrt, lower, upper, 0)).toEqual(byrealAmountsForLiquidity(liquidity, sqrt, lower, upper, true));
  });

  it("the band's liquidity fits the amounts at every price inside the band, and the band ends bound every price", () => {
    const liquidity = byrealLiquidityWithinPriceBand(sqrt, lower, upper, amounts.a, amounts.b, 1);
    expect(liquidity > 0n).toBe(true);
    const { low, high } = byrealSqrtPriceBand(sqrt, 1);
    const worst = byrealAmountsWithinPriceBand(liquidity, sqrt, lower, upper, 1);
    expect(worst.amount0 <= amounts.a && worst.amount1 <= amounts.b).toBe(true);
    for (let step = 0n; step <= 20n; step++) {
      const at = low + ((high - low) * step) / 20n;
      const need = byrealAmountsForLiquidity(liquidity, at, lower, upper, true);
      expect(need.amount0 <= worst.amount0 && need.amount1 <= worst.amount1).toBe(true);
    }
  });

  it("current-price sizing breaks on a far smaller move than the band absorbs; a wider band funds less", () => {
    const atPrice = byrealLiquidityForAmounts(sqrt, lower, upper, amounts.a, amounts.b);
    const nudged = byrealSqrtPriceBand(sqrt, 1).high - (byrealSqrtPriceBand(sqrt, 1).high - sqrt) * 49n / 50n; // ~0.02 bp up
    const need = byrealAmountsForLiquidity(atPrice, nudged, lower, upper, true);
    expect(need.amount0 > amounts.a || need.amount1 > amounts.b).toBe(true);
    const one = byrealLiquidityWithinPriceBand(sqrt, lower, upper, amounts.a, amounts.b, 1);
    const five = byrealLiquidityWithinPriceBand(sqrt, lower, upper, amounts.a, amounts.b, 5);
    expect(one < atPrice && five <= one).toBe(true);
  });

  it("a band that reaches past a range edge needs only the one token there", () => {
    const below = byrealSqrtPriceAtTick(46_040);
    // The whole band sits below the range: token0 only, so token1 does not limit the liquidity.
    expect(byrealLiquidityWithinPriceBand(below, lower, upper, 1_000_000n, 0n, 1)).toBe(byrealLiquidityForAmounts(below, lower, upper, 1_000_000n, 0n));
  });
});

describe("Byreal tick-array rent", () => {
  const disc = Buffer.from(BYREAL_DYN_TICK_ARRAY_DISCRIMINATOR);

  function dyn(allocatedOffset: number | null): Buffer {
    const data = Buffer.alloc(BYREAL_DYN_TICK_OFFSET_AT + 60);
    disc.copy(data, 0);
    if (allocatedOffset !== null) data[BYREAL_DYN_TICK_OFFSET_AT + allocatedOffset] = 1;
    return data;
  }

  it("charges a new array once, then 168 bytes for every further new tick", () => {
    const missing = byrealTickStorageQuote([{ data: null, start: 46_020, ticks: [46_030, 46_040] }], 1);
    expect(missing).toEqual({ missingArrays: 1, growthBytes: BYREAL_TICK_STATE_LEN });

    const twoArrays = byrealTickStorageQuote([
      { data: null, start: 46_020, ticks: [46_030, 46_100] },
      { data: null, start: 46_080, ticks: [46_030, 46_100] },
    ], 1);
    expect(twoArrays).toEqual({ missingArrays: 2, growthBytes: 0 });
  });

  it("grows an existing dynamic array only for ticks whose offset is empty", () => {
    const fresh = byrealTickStorageQuote([{ data: dyn(null), start: 46_020, ticks: [46_030, 46_040] }], 1);
    expect(fresh).toEqual({ missingArrays: 0, growthBytes: BYREAL_TICK_STATE_LEN * 2 });

    const used = byrealTickStorageQuote([{ data: dyn(10), start: 46_020, ticks: [46_030] }], 1);
    expect(used).toEqual({ missingArrays: 0, growthBytes: 0 });

    const fixed = Buffer.alloc(1024);
    expect(byrealTickStorageQuote([{ data: fixed, start: 46_020, ticks: [46_030] }], 1)).toEqual({ missingArrays: 0, growthBytes: 0 });
  });
});

describe("Byreal pool layout", () => {
  it("decodes the recorded SPCX/SPCXx pool account", () => {
    const raw = Buffer.from(readFileSync(join(here, "fixtures/spcx-pool.b64"), "utf8"), "base64");
    const pool = decodeByrealPool(raw);
    const spec = BYREAL_ALLOWLISTED_POOLS[0]!;
    expect(pool.mint0).toBe(spec.mintA);
    expect(pool.mint1).toBe(spec.mintB);
    expect(pool.decimals0).toBe(6);
    expect(pool.decimals1).toBe(8);
    expect(pool.tickSpacing).toBe(1);
    expect(pool.tickCurrent).toBe(46_057);
    expect(pool.tradeFeeRate).toBe(0);
    expect(pool.status).toBe(0);
    expect(pool.liquidity > 0n).toBe(true);
    expect(pool.sqrtPriceX64 > 0n).toBe(true);
  });

  it("turns the on-chain fee rates into the LP share", () => {
    expect(byrealTradeFeeFraction(0, 50)).toBe(0.00005);
    expect(byrealTradeFeeFraction(100, 50)).toBe(0.0001);
    expect(byrealLpFeeFraction(200_000, 0)).toBe(0.8);
    expect(byrealLpFeeFraction(900_000, 200_000)).toBeNull();
  });
});

describe("Byreal tick array liquidity", () => {
  const fixture = JSON.parse(readFileSync(join(here, "fixtures/spcx-liquidity-accounts.json"), "utf8")) as {
    pool: string; starts: number[]; accounts: Record<string, { owner: string; data: string } | null>;
  };
  const array = (start: number) => {
    const account = fixture.accounts[byrealTickArrayPda(POOL, start).toBase58()];
    if (!account) throw new Error(`fixture has no array at ${start}`);
    return Buffer.from(account.data, "base64");
  };

  it("reads the initialised ticks of a recorded dynamic array (liquidity_net signed, gross unsigned)", () => {
    const decoded = decodeByrealTickArrayLiquidity(array(46_020));
    expect(decoded.poolId).toBe(POOL.toBase58());
    expect(decoded.startTickIndex).toBe(46_020);
    // 6,936 bytes = 216 + 40 ticks; the 22 ticks with gross 0 are dropped.
    expect(array(46_020).length).toBe(216 + 40 * BYREAL_TICK_STATE_LEN);
    const byTick = new Map(decoded.ticks.map((tick) => [tick.tick, tick]));
    expect(byTick.get(46_060)).toMatchObject({ liquidityNet: -327_142_963_799n, liquidityGross: 327_142_963_799n });
    expect(byTick.get(46_048)).toMatchObject({ liquidityNet: 400_238_606_322n, liquidityGross: 400_238_606_322n });
    expect(decoded.ticks.every((tick) => tick.liquidityGross > 0n && tick.tick >= 46_020 && tick.tick < 46_080)).toBe(true);
  });

  it("rebuilds the active liquidity from the recorded pool and arrays (sum of nets at or below the current tick)", () => {
    const pool = decodeByrealPool(Buffer.from(fixture.accounts[POOL.toBase58()]!.data, "base64"));
    let active = 0n;
    for (const start of fixture.starts) {
      const account = fixture.accounts[byrealTickArrayPda(POOL, start).toBase58()];
      if (!account) continue;
      for (const tick of decodeByrealTickArrayLiquidity(Buffer.from(account.data, "base64")).ticks) {
        if (tick.tick <= pool.tickCurrent) active += tick.liquidityNet;
      }
    }
    // Ticks below the analysed window are not in the fixture, so the walk may fall short by their (tiny) net.
    const gap = Number(pool.liquidity - active) / Number(pool.liquidity);
    expect(gap).toBeGreaterThanOrEqual(0);
    expect(gap).toBeLessThan(0.001);
  });

  it("reads a fixed-layout array (all 60 ticks stored) and rejects anything else", () => {
    const fixed = Buffer.alloc(44 + 60 * BYREAL_TICK_STATE_LEN + 128);
    Buffer.from(BYREAL_FIXED_TICK_ARRAY_DISCRIMINATOR).copy(fixed, 0);
    POOL.toBuffer().copy(fixed, 8);
    fixed.writeInt32LE(-180, 40);
    const at = 44 + 5 * BYREAL_TICK_STATE_LEN;
    fixed.writeInt32LE(-175, at);
    fixed.writeBigInt64LE(-7n, at + 4); fixed.writeBigInt64LE(-1n, at + 12); // i128 -7
    fixed.writeBigUInt64LE(7n, at + 20);
    expect(decodeByrealTickArrayLiquidity(fixed)).toEqual({
      poolId: POOL.toBase58(), startTickIndex: -180, ticks: [{ tick: -175, liquidityNet: -7n, liquidityGross: 7n }],
    });
    expect(() => decodeByrealTickArrayLiquidity(Buffer.alloc(500))).toThrow(/Not a Byreal tick array/);
    expect(() => decodeByrealTickArrayLiquidity(array(46_020).subarray(0, 300))).toThrow(/length/);
    expect(() => decodeByrealTickArrayLiquidity(fixed.subarray(0, 1000))).toThrow(/length/);
  });
});

describe("Byreal tick fee growth and position fee checkpoints", () => {
  const fixture = JSON.parse(readFileSync(join(here, "fixtures/spcx-liquidity-accounts.json"), "utf8")) as { accounts: Record<string, { data: string } | null> };
  const array = Buffer.from(fixture.accounts[byrealTickArrayPda(POOL, 46_020).toBase58()]!.data, "base64");

  it("reads fee_growth_outside of an initialised tick from a live dynamic array (below the pool's global growth)", () => {
    const pool = decodeByrealPool(Buffer.from(fixture.accounts[POOL.toBase58()]!.data, "base64"));
    const growth = decodeByrealTickFeeGrowth(array, 46_043);
    expect(growth).toEqual({ tick: 46_043, feeGrowthOutside0X64: 117_302_696_859_811n, feeGrowthOutside1X64: 8_200_099_561_184_993n });
    expect(growth!.feeGrowthOutside0X64).toBeLessThanOrEqual(pool.feeGrowthGlobal0X64);
    expect(growth!.feeGrowthOutside1X64).toBeLessThanOrEqual(pool.feeGrowthGlobal1X64);
  });

  it("returns null for a tick the array does not hold or never initialised, and rejects other accounts", () => {
    expect(decodeByrealTickFeeGrowth(array, 46_021)).toBeNull();
    expect(decodeByrealTickFeeGrowth(array, 46_053)).toBeNull(); // slot present, no gross liquidity
    expect(() => decodeByrealTickFeeGrowth(Buffer.alloc(500), 1)).toThrow(/Not a Byreal tick array/);
    expect(() => decodeByrealTickFeeGrowth(array.subarray(0, 300), 1)).toThrow(/length/);
  });

  it("reads a fixed array's tick by its own index", () => {
    const fixed = Buffer.alloc(44 + 60 * BYREAL_TICK_STATE_LEN);
    Buffer.from(BYREAL_FIXED_TICK_ARRAY_DISCRIMINATOR).copy(fixed, 0);
    const at = 44 + 5 * BYREAL_TICK_STATE_LEN;
    fixed.writeInt32LE(35, at);
    fixed.writeBigUInt64LE(9n, at + 20);
    fixed.writeBigUInt64LE(7n, at + 36);
    fixed.writeBigUInt64LE(3n, at + 52);
    expect(decodeByrealTickFeeGrowth(fixed, 35)).toEqual({ tick: 35, feeGrowthOutside0X64: 7n, feeGrowthOutside1X64: 3n });
    expect(decodeByrealTickFeeGrowth(fixed, 36)).toBeNull();
  });

  it("decodes the personal position's fee growth checkpoints and fees owed at their account offsets", () => {
    const data = Buffer.alloc(BYREAL_PERSONAL_POSITION_LEN);
    Buffer.from(BYREAL_POSITION_DISCRIMINATOR).copy(data, 0);
    const o = 8 + 1 + 32 + 32 + 4 + 4 + 16;
    data.writeBigUInt64LE(11n, o);
    data.writeBigUInt64LE(22n, o + 16);
    data.writeBigUInt64LE(33n, o + 32);
    data.writeBigUInt64LE(44n, o + 40);
    const position = decodeByrealPersonalPosition(data);
    expect(position).toMatchObject({ feeGrowthInside0LastX64: 11n, feeGrowthInside1LastX64: 22n, tokenFeesOwed0: 33n, tokenFeesOwed1: 44n });
  });
});
