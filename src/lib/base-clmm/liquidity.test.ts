import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { decodeAerodromeTicksReturn, decodeSignedLiquidityNetWord, halfWindowBinsForBase } from "./liquidity";

/**
 * Live Aerodrome Slipstream `ticks(1332)` on cbETH/WETH (`0x03bf2066…08af`), 10 ABI words.
 * Word 1 is a negative `liquidityNet`. Decoding that word as uint128 flips the sign.
 */
const CBETH_WETH_TICK_1332 = "0x00000000000000000000000000000000000000000000006d00e5882e94ded4cfffffffffffffffffffffffffffffffffffffffffffffff92ff1a77d16b212b31ffffffffffffffffffffffffffffffffffffffffffffff92ff1a77d16b212b3100000000000000000000000000000000001ddd90f237158f6e3fcf42103c4a5300000000000000000000000000000000001a280c1157e9137721c22cae1b94fe0000000000000000000000000000001821fcfc29f44fa702660c64d9e3b767a80000000000000000000000000000000000000000000000000000000046f7b631000000000000000000000000000082c8000000000571483a5842a8ae56e67b45000000000000000000000000000000000000000000000000000000006ae60dce0000000000000000000000000000000000000000000000000000000000000001" as const;

describe("Aerodrome ticks() liquidityNet decoding", () => {
  it("reads word 1 as a signed 256-bit integer from a real Slipstream payload", () => {
    const decoded = decodeAerodromeTicksReturn(CBETH_WETH_TICK_1332);
    expect(decoded.initialized).toBe(true);
    expect(decoded.liquidityGross).toBe(2010759711537655370959n);
    expect(decoded.liquidityNet).toBe(-2010759711537655370959n);
  });

  it("does not treat the low 128 bits as unsigned, which would flip the sign", () => {
    const word1 = CBETH_WETH_TICK_1332.slice(2 + 64, 2 + 128);
    const unsigned128 = BigInt(`0x${word1}`) & ((1n << 128n) - 1n);
    expect(unsigned128).toBe(340282366920938461452614895894112840497n);
    expect(decodeSignedLiquidityNetWord(word1)).toBe(-2010759711537655370959n);
    expect(decodeSignedLiquidityNetWord(word1)).not.toBe(unsigned128);
  });
});

describe("halfWindowBinsForBase", () => {
  it("covers the wide preset and the hourly-candle tick range", () => {
    expect(halfWindowBinsForBase(1, 0)).toBeGreaterThanOrEqual(40);
    expect(halfWindowBinsForBase(1, 100, { lowTick: 10, highTick: 250 })).toBeGreaterThanOrEqual(150);
  });
});
