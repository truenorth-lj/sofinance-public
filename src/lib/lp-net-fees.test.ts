import { describe, expect, it } from "vitest";
import { lpFeeFraction } from "./range-apr/build-model";
import { hasPublishedProtocolFees, lpNetFees } from "./lp-net-fees";

describe("lpNetFees", () => {
  it("Meteora: subtracts a published protocol_fees amount (0 is a real zero, not missing)", () => {
    expect(lpNetFees({ feesUsd: 100, protocolFeesUsd: 5 })).toEqual({ feesUsd: 95, netted: true, lpShare: 0.95 });
    expect(lpNetFees({ feesUsd: 10, protocolFeesUsd: 0, protocolFeeShare: 0.05 })).toEqual({
      feesUsd: 10, netted: true, lpShare: 1,
    });
    expect(lpNetFees({ feesUsd: 4, protocolFeesUsd: 10 }).feesUsd).toBe(0);
  });

  it("Meteora: when protocol_fees is missing, applies protocol_fee_pct as a share", () => {
    expect(lpNetFees({ feesUsd: 100, protocolFeesUsd: null, protocolFeeShare: 0.05 })).toEqual({
      feesUsd: 95, netted: true, lpShare: 0.95,
    });
    expect(lpNetFees({ feesUsd: 20, protocolFeeShare: 0.1 }).feesUsd).toBeCloseTo(18, 12);
  });

  it("Raydium: applies lpFeeFraction from protocol + fund rates in parts per million", () => {
    const fraction = lpFeeFraction(120_000, 40_000);
    expect(fraction).toBeCloseTo(0.84, 12);
    expect(lpNetFees({ feesUsd: 100, lpFeeFraction: fraction })).toEqual({
      feesUsd: expect.closeTo(84, 12) as unknown as number,
      netted: true,
      lpShare: expect.closeTo(0.84, 12) as unknown as number,
    });
    expect(lpNetFees({ feesUsd: 50, lpFeeFraction: lpFeeFraction(130_000, 0) }).feesUsd).toBeCloseTo(43.5, 12);
  });

  it("leaves fees gross and netted=false when the protocol split is unknown", () => {
    expect(lpNetFees({ feesUsd: 40 })).toEqual({ feesUsd: 40, netted: false, lpShare: 1 });
    expect(lpNetFees({ feesUsd: 40, protocolFeesUsd: null, protocolFeeShare: null, lpFeeFraction: null }))
      .toEqual({ feesUsd: 40, netted: false, lpShare: 1 });
  });

  it("ignores out-of-range or non-finite inputs instead of guessing a share", () => {
    expect(lpNetFees({ feesUsd: 10, protocolFeeShare: 1.2, lpFeeFraction: 0.84 }).feesUsd).toBeCloseTo(8.4, 12);
    expect(lpNetFees({ feesUsd: 10, protocolFeeShare: -0.1 })).toEqual({ feesUsd: 10, netted: false, lpShare: 1 });
    expect(lpNetFees({ feesUsd: Number.NaN, protocolFeesUsd: 1 })).toEqual({ feesUsd: 0, netted: true, lpShare: 1 });
  });
});

describe("hasPublishedProtocolFees", () => {
  it("is true only for a finite, non-negative published amount (0 is a real zero)", () => {
    expect(hasPublishedProtocolFees(0.1)).toBe(true);
    expect(hasPublishedProtocolFees(0)).toBe(true);
    expect(hasPublishedProtocolFees(null)).toBe(false);
    expect(hasPublishedProtocolFees(undefined)).toBe(false);
    expect(hasPublishedProtocolFees(-1)).toBe(false);
    expect(hasPublishedProtocolFees(Number.NaN)).toBe(false);
  });
});
