import { describe, expect, it } from "vitest";
import { collectedFeesUsd, summarizeClosedPosition } from "./closed-position-summary";
import type { PositionCashflowEvent } from "@/lib/position-performance-events";

const open = (amountA = "10", amountB = "20"): PositionCashflowEvent => ({
  kind: "open", poolState: "3".repeat(32), nftOwner: "8".repeat(32), tickLower: 0, tickUpper: 10,
  liquidity: "1", amountA, amountB,
});
const decrease = (feeA: string, feeB: string): PositionCashflowEvent => ({
  kind: "decrease", positionNftMint: "1".repeat(32), liquidity: "1", principalA: "0", principalB: "0", feeA, feeB,
});

describe("summarizeClosedPosition", () => {
  it("uses the earliest open event and sums collected fees from decreases", () => {
    const summary = summarizeClosedPosition({
      openedAt: null,
      closedAt: "2026-03-02T00:00:00.000Z",
      transactions: [
        { blockTime: 1_700_000_200, events: [decrease("3", "4")] },
        { blockTime: 1_700_000_000, events: [open()] },
        { blockTime: 1_700_000_100, events: [decrease("7", "1")] },
      ],
    });
    expect(summary.openedAt).toBe(new Date(1_700_000_000 * 1000).toISOString());
    expect(summary.closedAt).toBe("2026-03-02T00:00:00.000Z");
    expect(summary.feesCollectedA).toBe(10n);
    expect(summary.feesCollectedB).toBe(5n);
  });

  it("keeps a stored open time when events have no block time", () => {
    const summary = summarizeClosedPosition({
      openedAt: "2026-01-01T00:00:00.000Z", closedAt: "2026-02-01T00:00:00.000Z",
      transactions: [{ blockTime: null, events: [open("1", "1")] }],
    });
    expect(summary.openedAt).toBe("2026-01-01T00:00:00.000Z");
  });
});

describe("collectedFeesUsd", () => {
  it("prices per-share amounts with decimals and ignores a zero side", () => {
    expect(collectedFeesUsd({
      feeA: 1_500_000n, feeB: 0n, decimalsA: 6, decimalsB: 9,
      priceA: { price: 2, basis: "per-share" }, priceB: null,
    })).toBe(3);
  });

  it("stays unknown when a non-zero side has no price", () => {
    expect(collectedFeesUsd({
      feeA: 1n, feeB: 1n, decimalsA: 0, decimalsB: 0,
      priceA: { price: 1, basis: "per-raw-unit" }, priceB: null,
    })).toBeNull();
  });
});
