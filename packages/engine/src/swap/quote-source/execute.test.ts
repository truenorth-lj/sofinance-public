import { describe, expect, it, vi } from "vitest";
import { BitgetQuoteError } from "./bitget/errors";
import { BitgetRouteError } from "./bitget/route";
import { selectSwapExecution, swapBuildFailure } from "./execute";
import type { SwapQuote } from "./types";

const quote = (outAmount: bigint, executable = false): SwapQuote => ({ provider: "bitget", inAmount: 1_000_000n, outAmount, executable, market: "bgwaggregator" });
const ready = { ready: true, reason: "" };
const jupiterOut = (value: { out: bigint }) => value.out;

describe("selectSwapExecution", () => {
  it("jupiter: builds only Jupiter and does not quote or build Bitget", async () => {
    const runJupiter = vi.fn(async () => "jupiter-tx");
    const quoteBitget = vi.fn();
    const runBitget = vi.fn();
    const log = vi.fn();
    await expect(selectSwapExecution({
      source: "jupiter", ready, runJupiter, quoteBitget, runBitget, quotedOut: () => 1n, failure: () => "x", log,
    })).resolves.toBe("jupiter-tx");
    expect(quoteBitget).not.toHaveBeenCalled();
    expect(runBitget).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
  });

  it("does not call Bitget when it is not ready", async () => {
    const quoteBitget = vi.fn();
    const runBitget = vi.fn();
    const log = vi.fn();
    await expect(selectSwapExecution({
      source: "bitget", ready: { ready: false, reason: "not_configured" }, runJupiter: async () => "jupiter-tx",
      quoteBitget, runBitget, quotedOut: () => 1n, failure: () => "x", log,
    })).resolves.toBe("jupiter-tx");
    expect(quoteBitget).not.toHaveBeenCalled();
    expect(runBitget).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith("jupiter", "not_configured");
  });

  it("bitget: falls back to Jupiter when the Bitget build fails", async () => {
    const runJupiter = vi.fn(async () => "jupiter-tx");
    const log = vi.fn();
    await expect(selectSwapExecution({
      source: "bitget", ready, runJupiter, quoteBitget: vi.fn(), runBitget: async () => { throw new BitgetQuoteError("timeout", "slow"); },
      quotedOut: () => 1n, failure: (error) => swapBuildFailure(error), log,
    })).resolves.toBe("jupiter-tx");
    expect(runJupiter).toHaveBeenCalledOnce();
    expect(log).toHaveBeenCalledWith("jupiter", "timeout");
  });

  it("best: executes Bitget only when its quote is executable and strictly larger, and keeps Jupiter on a tie", async () => {
    const larger = quote(11n, true);
    const tie = quote(10n, true);
    const runBitget = vi.fn(async (quoted?: SwapQuote) => ({ out: quoted?.outAmount ?? 0n }));
    const log = vi.fn();
    await expect(selectSwapExecution({
      source: "best", ready, runJupiter: async () => ({ out: 10n }), quoteBitget: async () => larger, runBitget,
      quotedOut: jupiterOut, failure: () => "x", log,
    })).resolves.toEqual({ out: larger.outAmount });
    expect(runBitget).toHaveBeenCalledWith(larger);
    expect(log).toHaveBeenCalledWith("bitget");

    runBitget.mockClear();
    log.mockClear();
    await expect(selectSwapExecution({
      source: "best", ready, runJupiter: async () => ({ out: 10n }), quoteBitget: async () => tie, runBitget,
      quotedOut: jupiterOut, failure: () => "x", log,
    })).resolves.toEqual({ out: 10n });
    expect(runBitget).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith("jupiter");
  });

  it("best: keeps the Jupiter result when a better Bitget quote cannot be built", async () => {
    const log = vi.fn();
    await expect(selectSwapExecution({
      source: "best", ready, runJupiter: async () => ({ out: 10n }), quoteBitget: async () => quote(20n, true),
      runBitget: async () => { throw new BitgetRouteError("expired", "stale"); },
      quotedOut: jupiterOut, failure: (error) => swapBuildFailure(error), log,
    })).resolves.toEqual({ out: 10n });
    expect(log).toHaveBeenCalledWith("jupiter", "expired");
  });

  it("best: builds Bitget when Jupiter failed and the Bitget quote is executable", async () => {
    const bitget = quote(1n, true);
    const error = new Error("Jupiter has no route");
    await expect(selectSwapExecution({
      source: "best", ready, runJupiter: async () => { throw error; }, quoteBitget: async () => bitget,
      runBitget: async () => "bitget-tx", quotedOut: () => { throw new Error("no jupiter output"); }, failure: () => "x", log: vi.fn(),
    })).resolves.toBe("bitget-tx");
  });

  it("best: raises the Jupiter error when both fail", async () => {
    const error = new Error("Jupiter has no route");
    await expect(selectSwapExecution({
      source: "best", ready, runJupiter: async () => { throw error; }, quoteBitget: async () => { throw new BitgetQuoteError("http", "no"); },
      runBitget: vi.fn(), quotedOut: () => 1n, failure: () => "http", log: vi.fn(),
    })).rejects.toBe(error);
  });

  it("starts Jupiter before the Bitget quote settles", async () => {
    let jupiterStarted = false;
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const pending = selectSwapExecution({
      source: "best", ready,
      runJupiter: async () => { jupiterStarted = true; return { out: 1n }; },
      quoteBitget: async () => { expect(jupiterStarted).toBe(true); await gate; return quote(1n, true); },
      runBitget: vi.fn(), quotedOut: jupiterOut, failure: () => "x", log: vi.fn(),
    });
    release();
    await pending;
  });
});

describe("swapBuildFailure", () => {
  it("keeps Bitget reasons and maps anything else to network unless the caller classifies it", () => {
    expect(swapBuildFailure(new BitgetRouteError("min_out", "low"))).toBe("min_out");
    expect(swapBuildFailure(new BitgetQuoteError("rate_limited", "skip"))).toBe("rate_limited");
    expect(swapBuildFailure(new Error("boom"))).toBe("network");
    expect(swapBuildFailure(new Error("spot"), () => "spot_swap_fee_mismatch")).toBe("spot_swap_fee_mismatch");
  });
});
