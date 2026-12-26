import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeSolanaAdapter, fakeSolanaDescriptor } from "./__contract__/testing/fake-dex";
import { createDexRegistry } from "./registry";
import type { PositionPerformance } from "./adapter";
import { portfolioAbortable, PORTFOLIO_HISTORY_DEADLINE_MS, PORTFOLIO_POSITION_DEADLINE_MS } from "./portfolio-workers";

const KEY = "meteora-dlmm:11111111111111111111111111111111";
const report = {
  evaluatedAtIso: "2026-12-25T00:00:00.000Z",
  stock: { symbol: "NVDA", sharesNow: 1.5, valueUsd: 180, feeUsd: 2 },
  metrics: { currentEquityUsd: 180, uncollectedFeesUsd: 1.25, feesEarnedUsd: 4 },
};

function performanceOf(partial: boolean): PositionPerformance {
  return {
    key: KEY, depositedUsd: 100, withdrawnUsd: 0, feesClaimedUsd: 2, feesUnclaimedUsd: 1.25, currentValueUsd: 180, pnlUsd: 0,
    partial, report: report as never,
  };
}

describe("generic Portfolio reader live holdings vs fee history", () => {
  it("keeps Shares, Value and Unclaimed fees when the full history read fails", async () => {
    const adapter = fakeSolanaAdapter();
    vi.spyOn(adapter, "performance").mockImplementation(async (_key, options) => {
      if (options?.skipHistory) return performanceOf(true);
      throw new Error("history RPC timed out");
    });
    const registry = createDexRegistry([{ descriptor: fakeSolanaDescriptor, adapter: async () => adapter }]);
    const reader = await registry.preparePortfolio("meteora-dlmm", { wallet: "W", positions: [{ key: KEY }] } as never, new AbortController().signal);
    const row = await reader!({ key: KEY }, new AbortController().signal);
    expect(row).toMatchObject({
      historyComplete: false, historyRefreshResolved: false, historyStatus: "updating",
      figures: { stock: "NVDA", shares: 1.5, valueUsd: 180, unclaimedFeesUsd: 1.25, cumulativeFeesUsd: null },
    });
  });

  it("still fails the row when live holdings themselves cannot be read", async () => {
    const adapter = fakeSolanaAdapter();
    vi.spyOn(adapter, "performance").mockRejectedValue(new Error("position accounts unavailable"));
    const registry = createDexRegistry([{ descriptor: fakeSolanaDescriptor, adapter: async () => adapter }]);
    const reader = await registry.preparePortfolio("meteora-dlmm", { wallet: "W", positions: [{ key: KEY }] } as never, new AbortController().signal);
    await expect(reader!({ key: KEY }, new AbortController().signal)).rejects.toThrow("position accounts unavailable");
  });

  it("returns complete history figures when both reads succeed", async () => {
    const adapter = fakeSolanaAdapter();
    vi.spyOn(adapter, "performance").mockImplementation(async (_key, options) => performanceOf(Boolean(options?.skipHistory)));
    const registry = createDexRegistry([{ descriptor: fakeSolanaDescriptor, adapter: async () => adapter }]);
    const reader = await registry.preparePortfolio("meteora-dlmm", { wallet: "W", positions: [{ key: KEY }] } as never, new AbortController().signal);
    const row = await reader!({ key: KEY }, new AbortController().signal);
    expect(row).toMatchObject({
      historyComplete: true,
      figures: { stock: "NVDA", shares: 1.5, valueUsd: 180, unclaimedFeesUsd: 1.25, cumulativeFeesUsd: 4 },
    });
  });
});

function mockRowTimeouts() {
  vi.useFakeTimers();
  vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(new DOMException("deadline", "TimeoutError")), ms);
    return controller.signal;
  });
}

async function prepareReader(adapter: ReturnType<typeof fakeSolanaAdapter>) {
  const registry = createDexRegistry([{ descriptor: fakeSolanaDescriptor, adapter: async () => adapter }]);
  return registry.preparePortfolio("meteora-dlmm", { wallet: "W", positions: [{ key: KEY }] } as never, new AbortController().signal);
}

describe("generic Portfolio reader deadlines", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("keeps live holdings when history hangs past the inner timeout", async () => {
    mockRowTimeouts();
    const adapter = fakeSolanaAdapter();
    vi.spyOn(adapter, "performance").mockImplementation(async (_key, options) => {
      if (options?.skipHistory) return performanceOf(true);
      return new Promise(() => {});
    });
    const reader = await prepareReader(adapter);
    const rowSignal = AbortSignal.any([new AbortController().signal, AbortSignal.timeout(PORTFOLIO_POSITION_DEADLINE_MS)]);
    const pending = portfolioAbortable(reader!({ key: KEY }, rowSignal), rowSignal);
    await vi.advanceTimersByTimeAsync(PORTFOLIO_HISTORY_DEADLINE_MS + 1);
    await expect(pending).resolves.toMatchObject({
      historyComplete: false, historyRefreshResolved: false, historyStatus: "updating",
      figures: { stock: "NVDA", shares: 1.5, valueUsd: 180, unclaimedFeesUsd: 1.25, cumulativeFeesUsd: null },
    });
    expect(rowSignal.aborted).toBe(false);
  });

  it("fails the row when live holdings hang past the 12s outer deadline", async () => {
    mockRowTimeouts();
    const adapter = fakeSolanaAdapter();
    vi.spyOn(adapter, "performance").mockImplementation(() => new Promise(() => {}));
    const reader = await prepareReader(adapter);
    const rowSignal = AbortSignal.any([new AbortController().signal, AbortSignal.timeout(PORTFOLIO_POSITION_DEADLINE_MS)]);
    const pending = portfolioAbortable(reader!({ key: KEY }, rowSignal), rowSignal);
    const failed = expect(pending).rejects.toBeTruthy();
    await vi.advanceTimersByTimeAsync(PORTFOLIO_POSITION_DEADLINE_MS + 1);
    await failed;
    expect(rowSignal.aborted).toBe(true);
  });
});
