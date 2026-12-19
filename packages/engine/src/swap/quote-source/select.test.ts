import { describe, expect, it, vi } from "vitest";
import { BitgetQuoteError } from "./bitget/errors";
import { compareSwapQuoteInBackground } from "./compare";
import { formatSwapQuoteSelection, outputDeltaBps, selectSwapQuote } from "./select";
import type { SwapQuote, SwapQuoteProvider, SwapQuoteRequest } from "./types";

const request: SwapQuoteRequest = { inputMint: "USDC", outputMint: "NVDAx", amount: 1_000_000n, feeBps: 10 };
const quote = (provider: SwapQuote["provider"], outAmount: bigint): SwapQuote => ({ provider, inAmount: 1_000_000n, outAmount, executable: provider === "jupiter" });
const provider = (id: SwapQuote["provider"], result: () => Promise<SwapQuote>): SwapQuoteProvider & { quote: ReturnType<typeof vi.fn>; build: ReturnType<typeof vi.fn> } =>
  ({
    id, fallback: id === "jupiter", quote: vi.fn(result), build: vi.fn(async () => { throw new Error("quote selection does not build"); }),
    ready: () => ({ ready: true, reason: "" }), executionBlockers: () => [], canBuild: () => false,
    failureReason: (error: unknown) => error instanceof BitgetQuoteError ? error.reason : null,
    executedLog: () => ({}), failureLog: (reason: string) => ({ bitgetFailure: reason }),
  });

describe("selectSwapQuote", () => {
  it("jupiter: never asks Bitget", async () => {
    const jupiter = provider("jupiter", async () => quote("jupiter", 100n));
    const bitget = provider("bitget", async () => quote("bitget", 200n));
    const selection = await selectSwapQuote(request, { source: "jupiter", jupiter, bitget });
    expect(bitget.quote).not.toHaveBeenCalled();
    expect(bitget.build).not.toHaveBeenCalled();
    expect(jupiter.build).not.toHaveBeenCalled();
    expect(selection).toMatchObject({ selected: { provider: "jupiter" }, execution: { provider: "jupiter" }, bitget: null, bitgetFailure: null, bitgetVsJupiterBps: null });
  });

  it("bitget: selects Bitget even when worse, but execution stays Jupiter", async () => {
    const selection = await selectSwapQuote(request, { source: "bitget",
      jupiter: provider("jupiter", async () => quote("jupiter", 10_000n)), bitget: provider("bitget", async () => quote("bitget", 9_990n)) });
    expect(selection.selected.provider).toBe("bitget");
    expect(selection.execution.provider).toBe("jupiter");
    expect(selection.bitgetVsJupiterBps).toBe(-10);
  });

  it("executes Bitget only when its quote is executable", async () => {
    const executableBitget = { ...quote("bitget", 10_010n), executable: true };
    const selection = await selectSwapQuote(request, { source: "best",
      jupiter: provider("jupiter", async () => quote("jupiter", 10_000n)), bitget: provider("bitget", async () => executableBitget) });
    expect(selection.execution).toBe(executableBitget);
  });

  it.each([[10_010n, "bitget"], [10_000n, "jupiter"], [9_999n, "jupiter"]] as const)("best: Bitget %s vs Jupiter 10000 selects %s", async (bitgetOut, expected) => {
    const selection = await selectSwapQuote(request, { source: "best",
      jupiter: provider("jupiter", async () => quote("jupiter", 10_000n)), bitget: provider("bitget", async () => quote("bitget", bitgetOut)) });
    expect(selection.selected.provider).toBe(expected);
    expect(selection.execution.provider).toBe("jupiter");
  });

  it.each(["not_configured", "rate_limited", "timeout", "http", "api_error", "invalid_response"] as const)("falls back to Jupiter when Bitget fails with %s", async (reason) => {
    for (const source of ["bitget", "best"] as const) {
      const selection = await selectSwapQuote(request, { source,
        jupiter: provider("jupiter", async () => quote("jupiter", 100n)), bitget: provider("bitget", async () => { throw new BitgetQuoteError(reason, reason); }) });
      expect(selection).toMatchObject({ selected: { provider: "jupiter" }, bitget: null, bitgetFailure: reason });
    }
  });

  it("logs a local limiter apart from Bitget HTTP 429", async () => {
    const local = await selectSwapQuote(request, { source: "best",
      jupiter: provider("jupiter", async () => quote("jupiter", 100n)),
      bitget: provider("bitget", async () => { throw new BitgetQuoteError("rate_limited", "skip", { limiter: "local" }); }) });
    const localLine = JSON.parse(formatSwapQuoteSelection(local, "spot-swap-quote")) as { detail?: string; httpStatus?: number };
    expect(localLine).toMatchObject({ bitgetFailure: "rate_limited", detail: "local" });
    expect(localLine).not.toHaveProperty("httpStatus");
    const upstream = await selectSwapQuote(request, { source: "best",
      jupiter: provider("jupiter", async () => quote("jupiter", 100n)),
      bitget: provider("bitget", async () => { throw new BitgetQuoteError("rate_limited", "limited", { status: 429, limiter: "upstream" }); }) });
    expect(JSON.parse(formatSwapQuoteSelection(upstream, "spot-swap-quote"))).toMatchObject({
      bitgetFailure: "rate_limited", detail: "upstream", httpStatus: 429,
    });
  });

  it("an unexpected Bitget exception also falls back", async () => {
    const selection = await selectSwapQuote(request, { source: "best",
      jupiter: provider("jupiter", async () => quote("jupiter", 100n)), bitget: provider("bitget", async () => { throw new Error("boom"); }) });
    expect(selection).toMatchObject({ selected: { provider: "jupiter" }, bitgetFailure: "network" });
  });

  it("Jupiter errors propagate unchanged, as today", async () => {
    const error = new Error("Jupiter has no available route");
    await expect(selectSwapQuote(request, { source: "best",
      jupiter: provider("jupiter", async () => { throw error; }), bitget: provider("bitget", async () => quote("bitget", 1n)) })).rejects.toBe(error);
  });

  it("asks both providers concurrently", async () => {
    const order: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const jupiter = provider("jupiter", async () => { order.push("jupiter:start"); await gate; return quote("jupiter", 1n); });
    const bitget = provider("bitget", async () => { order.push("bitget:start"); release(); return quote("bitget", 1n); });
    await selectSwapQuote(request, { source: "best", jupiter, bitget });
    expect(order).toEqual(expect.arrayContaining(["jupiter:start", "bitget:start"]));
  });
});

describe("outputDeltaBps", () => {
  it("reports signed bps with two decimals and guards a zero baseline", () => {
    expect(outputDeltaBps(10_015n, 10_000n)).toBe(15);
    expect(outputDeltaBps(999_877n, 1_000_000n)).toBe(-1.23);
    expect(outputDeltaBps(1n, 0n)).toBeNull();
  });
});

describe("compareSwapQuoteInBackground", () => {
  const route = { inAmount: "1000000", outAmount: "10000", priceImpactPct: "0.001" };
  const config = (source: "jupiter" | "bitget" | "best") => ({ source, invalidSource: null, bitget: null, bitgetTimeoutMs: 100 });

  it("is a no-op by default: no Bitget request, no log", async () => {
    const log = vi.fn();
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    await expect(compareSwapQuoteInBackground({ request, jupiterRoute: Promise.resolve(route), context: "test", config: config("jupiter"), log })).resolves.toBeNull();
    expect(log).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it("without Bitget keys, logs the Jupiter fallback and makes no request", async () => {
    const log = vi.fn();
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const selection = await compareSwapQuoteInBackground({ request, jupiterRoute: Promise.resolve(route), context: "test", config: config("best"), log });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(selection).toMatchObject({ selected: { provider: "jupiter" }, bitgetFailure: "not_configured" });
    expect(JSON.parse(log.mock.calls[0]![0])).toMatchObject({ swapQuoteSource: true, context: "test", source: "best", selected: "jupiter", executed: "jupiter", bitgetFailure: "not_configured" });
    fetchSpy.mockRestore();
  });

  it("never rejects when the Jupiter quote itself failed", async () => {
    const log = vi.fn();
    await expect(compareSwapQuoteInBackground({ request, jupiterRoute: Promise.resolve(null), context: "test", config: config("best"), log })).resolves.toBeNull();
    expect(log).not.toHaveBeenCalled();
  });
});

describe("formatSwapQuoteSelection", () => {
  it("logs amounts and bps only", () => {
    const line = formatSwapQuoteSelection({ source: "best", selected: quote("bitget", 10_010n), execution: quote("jupiter", 10_000n),
      jupiter: quote("jupiter", 10_000n), bitget: { ...quote("bitget", 10_010n), market: "bgw.aggregator" }, bitgetFailure: null, bitgetVsJupiterBps: 10 }, "spot-swap-quote");
    expect(JSON.parse(line)).toEqual({ swapQuoteSource: true, context: "spot-swap-quote", source: "best", selected: "bitget", executed: "jupiter",
      inputAmount: "1000000", jupiterOut: "10000", bitgetOut: "10010", bitgetVsJupiterBps: 10, bitgetMarket: "bgw.aggregator" });
  });

  it("adds why Bitget did not execute when it quoted", () => {
    const selection = { source: "best" as const, selected: quote("bitget", 10_010n), execution: quote("jupiter", 10_000n),
      jupiter: quote("jupiter", 10_000n), bitget: quote("bitget", 10_010n), bitgetFailure: null, bitgetVsJupiterBps: 10 };
    expect(JSON.parse(formatSwapQuoteSelection(selection, "x", ["partner_fee_not_applied", "router_not_allowlisted"])))
      .toMatchObject({ executed: "jupiter", bitgetExecutionBlockers: ["partner_fee_not_applied", "router_not_allowlisted"] });
    expect(JSON.parse(formatSwapQuoteSelection({ ...selection, bitget: null }, "x", ["partner_fee_not_applied"]))).not.toHaveProperty("bitgetExecutionBlockers");
  });
});
