import { describe, expect, it, vi } from "vitest";
import { BitgetQuoteError } from "./bitget/errors";
import { createBitgetSwapProvider } from "./bitget/provider";
import { BitgetRouteError } from "./bitget/route";
import { selectSwapExecution, swapBuildFailure } from "./execute";
import type { SwapProvider, SwapQuote, SwapQuoteRequest } from "./types";

const request: SwapQuoteRequest = { inputMint: "USDC", outputMint: "NVDAx", amount: 1_000_000n, feeBps: 10 };
const quote = (outAmount: bigint, executable = false): SwapQuote => ({ provider: "bitget", inAmount: 1_000_000n, outAmount, executable, market: "bgwaggregator" });
const jupiterOut = (value: { out: bigint }) => value.out;
const bitget = createBitgetSwapProvider(null, { timeoutMs: 1 });

function fake(id: string, fallback: boolean, impl: {
  ready?: { ready: boolean; reason: string };
  quote?: () => Promise<SwapQuote>;
  canBuild?: (quote: SwapQuote) => boolean;
} = {}): SwapProvider {
  return {
    id, fallback,
    ready: () => impl.ready ?? { ready: true, reason: "" },
    executionBlockers: () => [],
    quote: vi.fn(impl.quote ?? (async () => quote(1n))),
    build: vi.fn(async () => { throw new Error("selection build is the caller's"); }),
    canBuild: impl.canBuild ?? ((item) => Boolean(item.executable && item.market)),
    failureReason: (error) => bitget.failureReason(error),
    executedLog(): Record<string, number> {
      return id === "bitget" ? { bitgetOwnFeeBps: 3, totalFeeBps: 13 } : {};
    },
    failureLog(reason): Record<string, string> {
      return id === "bitget" ? { bitgetFailure: reason } : {};
    },
  };
}

describe("selectSwapExecution", () => {
  it("jupiter: builds only the fallback and does not quote or build another provider", async () => {
    const jupiter = fake("jupiter", true);
    const alternate = fake("bitget", false);
    const build = vi.fn(async (provider: SwapProvider) => provider.id);
    const log = vi.fn();
    await expect(selectSwapExecution({
      source: "jupiter", providers: [jupiter, alternate], request, build, quotedOut: () => 1n, log,
    })).resolves.toBe("jupiter");
    expect(alternate.quote).not.toHaveBeenCalled();
    expect(build).toHaveBeenCalledTimes(1);
    expect(build).toHaveBeenCalledWith(jupiter);
    expect(log).not.toHaveBeenCalled();
  });

  it("does not quote a provider that is not ready", async () => {
    const jupiter = fake("jupiter", true);
    const alternate = fake("bitget", false, { ready: { ready: false, reason: "not_configured" } });
    const build = vi.fn(async (provider: SwapProvider) => provider.id);
    const log = vi.fn();
    await expect(selectSwapExecution({
      source: "bitget", providers: [jupiter, alternate], request, build, quotedOut: () => 1n, log,
    })).resolves.toBe("jupiter");
    expect(alternate.quote).not.toHaveBeenCalled();
    expect(build).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith("jupiter", "not_configured");
  });

  it("bitget: falls back when that provider's build fails", async () => {
    const jupiter = fake("jupiter", true);
    const alternate = fake("bitget", false);
    const log = vi.fn();
    const build = vi.fn(async (provider: SwapProvider) => {
      if (!provider.fallback) throw new BitgetQuoteError("timeout", "slow");
      return "jupiter-tx";
    });
    await expect(selectSwapExecution({
      source: "bitget", providers: [jupiter, alternate], request, build, quotedOut: () => 1n, log,
    })).resolves.toBe("jupiter-tx");
    expect(alternate.quote).not.toHaveBeenCalled();
    expect(build).toHaveBeenCalledTimes(2);
    expect(log).toHaveBeenCalledWith("jupiter", "timeout");
  });

  it("best: builds an alternate only when its quote can be built and is strictly larger, and keeps the fallback on a tie", async () => {
    const jupiter = fake("jupiter", true);
    const larger = quote(11n, true);
    const tie = quote(10n, true);
    const alternate = fake("bitget", false);
    const log = vi.fn();
    const build = vi.fn(async (provider: SwapProvider, quoted?: SwapQuote) => provider.fallback ? { out: 10n } : { out: quoted?.outAmount ?? 0n });
    vi.mocked(alternate.quote).mockResolvedValueOnce(larger);
    await expect(selectSwapExecution({
      source: "best", providers: [jupiter, alternate], request, build, quotedOut: jupiterOut, log,
    })).resolves.toEqual({ out: larger.outAmount });
    expect(alternate.quote).toHaveBeenCalledWith(request);
    expect(build).toHaveBeenLastCalledWith(alternate, larger);
    expect(log).toHaveBeenCalledWith("bitget", undefined);

    build.mockClear();
    log.mockClear();
    vi.mocked(alternate.quote).mockResolvedValueOnce(tie);
    await expect(selectSwapExecution({
      source: "best", providers: [jupiter, alternate], request, build, quotedOut: jupiterOut, log,
    })).resolves.toEqual({ out: 10n });
    expect(build).toHaveBeenCalledTimes(1);
    expect(build).toHaveBeenCalledWith(jupiter);
    expect(log).toHaveBeenCalledWith("jupiter", undefined);
  });

  it("best: keeps the fallback when a better quote cannot be built", async () => {
    const jupiter = fake("jupiter", true);
    const alternate = fake("bitget", false, { quote: async () => quote(20n, true) });
    const log = vi.fn();
    const build = vi.fn(async (provider: SwapProvider) => {
      if (!provider.fallback) throw new BitgetRouteError("expired", "stale");
      return { out: 10n };
    });
    await expect(selectSwapExecution({
      source: "best", providers: [jupiter, alternate], request, build, quotedOut: jupiterOut, log,
    })).resolves.toEqual({ out: 10n });
    expect(log).toHaveBeenCalledWith("jupiter", "expired");
  });

  it("best: builds the alternate when the fallback failed and the quote can be built", async () => {
    const jupiter = fake("jupiter", true);
    const alternate = fake("bitget", false, { quote: async () => quote(1n, true) });
    const error = new Error("Jupiter has no route");
    await expect(selectSwapExecution({
      source: "best", providers: [jupiter, alternate], request,
      build: async (provider) => { if (provider.fallback) throw error; return "bitget-tx"; },
      quotedOut: () => { throw new Error("no jupiter output"); }, log: vi.fn(),
    })).resolves.toBe("bitget-tx");
  });

  it("best: raises the fallback error when both fail", async () => {
    const jupiter = fake("jupiter", true);
    const alternate = fake("bitget", false, { quote: async () => { throw new BitgetQuoteError("http", "no"); } });
    const error = new Error("Jupiter has no route");
    const build = vi.fn(async () => { throw error; });
    await expect(selectSwapExecution({
      source: "best", providers: [jupiter, alternate], request, build, quotedOut: () => 1n, log: vi.fn(),
    })).rejects.toBe(error);
    expect(build).toHaveBeenCalledTimes(1);
  });

  it("starts the fallback before the other quote settles", async () => {
    const jupiter = fake("jupiter", true);
    const alternate = fake("bitget", false);
    let started = false;
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    vi.mocked(alternate.quote).mockImplementation(async () => { expect(started).toBe(true); await gate; return quote(1n, true); });
    const pending = selectSwapExecution({
      source: "best", providers: [jupiter, alternate], request,
      build: async () => { started = true; return { out: 1n }; },
      quotedOut: jupiterOut, log: vi.fn(),
    });
    release();
    await pending;
  });

  it("selects a registered provider by id without a named branch", async () => {
    const jupiter = fake("jupiter", true);
    const echo = fake("echo", false, { quote: async () => ({ ...quote(5n, true), provider: "bitget" }) });
    const build = vi.fn(async (provider: SwapProvider) => provider.id);
    await expect(selectSwapExecution({
      source: "echo" as "bitget", providers: [jupiter, echo], request, build, quotedOut: () => 1n, log: vi.fn(),
    })).resolves.toBe("echo");
    expect(jupiter.quote).not.toHaveBeenCalled();
    expect(echo.quote).not.toHaveBeenCalled();
  });
});

describe("swapBuildFailure", () => {
  it("keeps a provider's reason and maps anything else to network unless the caller classifies it", () => {
    const providers = [bitget];
    expect(swapBuildFailure(new BitgetRouteError("min_out", "low"), providers)).toBe("min_out");
    expect(swapBuildFailure(new BitgetQuoteError("rate_limited", "skip"), providers)).toBe("rate_limited");
    expect(swapBuildFailure(new Error("boom"), providers)).toBe("network");
    expect(swapBuildFailure(new Error("spot"), providers, () => "spot_swap_fee_mismatch")).toBe("spot_swap_fee_mismatch");
  });
});
