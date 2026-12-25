import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { basePoolById } from "@sofinance/engine/protocols/base-cl";
import { saveBasePoolApr } from "./apr-store";
import { feeBpsFromPips, readBasePoolFee, resetBasePoolFeesForTests, setBasePoolFeeReader } from "./fee";

const aero = basePoolById("0x03bf20662f76312aec31ef28d4a024e1eca108af")!;

beforeEach(() => {
  vi.stubEnv("SOFINANCE_RWA_DATABASE_URL", "");
  vi.stubEnv("DATABASE_URL", "");
  resetBasePoolFeesForTests();
});

describe("Base pool fee", () => {
  it("converts live pips to bps", () => {
    expect(feeBpsFromPips(32)).toBe(0.32);
    expect(feeBpsFromPips(50)).toBe(0.5);
    expect(feeBpsFromPips(221)).toBe(2.21);
  });

  it("falls back to a saved fee and marks the read delayed when live reading fails", async () => {
    await saveBasePoolApr({
      poolId: aero.poolId, fetchedAt: "2026-01-08T00:00:00.000Z", tvlUsd: 1, volume24hUsd: 1,
      price0Usd: 1, price1Usd: 1, tick: aero.tickCurrent, sqrtPriceX96: aero.sqrtPriceX96.toString(),
      days: [{ time: 1, volumeUsd: 1, tvlUsd: 1, aprPct: 1, feePips: 32 }],
      feePips: 32,
    });
    setBasePoolFeeReader(null);
    resetBasePoolFeesForTests();
    const fee = await readBasePoolFee(aero);
    expect(fee).toMatchObject({ source: "saved", delayed: true, feePips: 32, feeBps: 0.32 });
  });

  it("falls back to listedFeeBps only when no saved fee exists, and marks the fee delayed", async () => {
    const other = basePoolById("0x7f5964d8130d4f0c2ed9e7a4d6516bddc218ce95")!;
    const fee = await readBasePoolFee(other);
    expect(fee).toMatchObject({ source: "listed", delayed: true, feeBps: other.listedFeeBps });
  });
});
