import { createHmac } from "node:crypto";
import { Keypair } from "@solana/web3.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BITGET_MIN_INTERVAL_MS, BITGET_QUOTE_PATH, BITGET_SWAP_PATH, bitgetQuote, bitgetSwapOrderPayload, resetBitgetRateGate, type BitgetQuoteBody, type BitgetSwapBody } from "./client";
import { BitgetQuoteError } from "./errors";
import { createBitgetQuoteProvider } from "./provider";
import { bitgetSignature } from "./sign";

const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const NVDAX = "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh";
const credentials = { apiKey: "test-key", apiSecret: "test-secret" };
const body: BitgetQuoteBody = { fromChain: "sol", toChain: "sol", fromContract: USDC, toContract: NVDAX, fromAmount: "999000000", amountUnit: "wei", feeRate: 0 };
const json = (payload: unknown, status = 200) => new Response(JSON.stringify(payload), { status, headers: { "Content-Type": "application/json" } });
const ok = (toAmount = "512345678", extra: Record<string, unknown> = {}) => json({ status: 0, error_code: 0, data: { toAmount, amountUnit: "wei", market: "bgw.aggregator", estimateRevert: false, ...extra } });
let clock = 1_000_000;
const now = () => clock;

beforeEach(() => { resetBitgetRateGate(); clock = 1_000_000; });
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });

describe("bitgetSignature", () => {
  it("signs the sorted canonical JSON with the raw body string", () => {
    const raw = JSON.stringify({ b: 1, a: 2 });
    const canonical = `{"apiPath":"/p","body":"{\\"b\\":1,\\"a\\":2}","x-api-key":"k","x-api-timestamp":"17"}`;
    const expected = createHmac("sha256", "s").update(canonical).digest("base64");
    expect(bitgetSignature({ apiPath: "/p", body: raw, apiKey: "k", apiSecret: "s", timestamp: "17" })).toBe(expected);
  });
});

describe("bitgetQuote", () => {
  it("posts a signed read-only quote and parses the smallest-unit output", async () => {
    const fetcher = vi.fn().mockResolvedValue(ok());
    await expect(bitgetQuote(body, { credentials, timeoutMs: 1_000, fetcher, now })).resolves.toEqual({ toAmount: 512345678n, market: "bgw.aggregator", estimateRevert: false });
    const [url, init] = fetcher.mock.calls[0]!;
    expect(String(url)).toBe(`https://bopenapi.bgwapi.io${BITGET_QUOTE_PATH}`);
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual(body);
    expect(init.headers["x-api-key"]).toBe("test-key");
    expect(init.headers["x-api-timestamp"]).toBe(String(clock));
    expect(init.headers["x-api-signature"]).toBe(bitgetSignature({ apiPath: BITGET_QUOTE_PATH, body: init.body, ...credentials, timestamp: String(clock) }));
    expect(JSON.stringify(init.headers)).not.toContain("test-secret");
  });

  it("waits out the remainder of the interval instead of a false local rate limit", async () => {
    const fetcher = vi.fn().mockImplementation(async () => ok());
    const slept: number[] = [];
    const sleep = async (ms: number) => { slept.push(ms); clock += ms; };
    await bitgetQuote(body, { credentials, timeoutMs: 5_000, fetcher, now });
    clock += 400;
    await bitgetQuote(body, { credentials, timeoutMs: 5_000, fetcher, now, sleep });
    expect(slept).toEqual([BITGET_MIN_INTERVAL_MS - 400]);
    expect(slept[0]).toBeLessThanOrEqual(BITGET_MIN_INTERVAL_MS);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("rejects when the wait would use the whole timeout, without calling Bitget", async () => {
    const fetcher = vi.fn().mockImplementation(async () => ok());
    const sleep = vi.fn();
    await bitgetQuote(body, { credentials, timeoutMs: 5_000, fetcher, now });
    clock += 100;
    await expect(bitgetQuote(body, { credentials, timeoutMs: 500, fetcher, now, sleep })).rejects.toMatchObject({
      reason: "rate_limited", detail: { limiter: "local" },
    });
    expect(sleep).not.toHaveBeenCalled();
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("does not queue a second waiter", async () => {
    const fetcher = vi.fn().mockImplementation(async () => ok());
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const sleep = vi.fn(async (ms: number) => {
      expect(ms).toBeLessThanOrEqual(BITGET_MIN_INTERVAL_MS);
      return gate;
    });
    await bitgetQuote(body, { credentials, timeoutMs: 5_000, fetcher, now });
    const first = bitgetQuote(body, { credentials, timeoutMs: 5_000, fetcher, now, sleep });
    try {
      const second = bitgetQuote(body, { credentials, timeoutMs: 5_000, fetcher, now, sleep });
      await expect(second).rejects.toMatchObject({ reason: "rate_limited", detail: { limiter: "local" } });
      expect(sleep).toHaveBeenCalledTimes(1);
    } finally {
      clock += BITGET_MIN_INTERVAL_MS;
      release();
    }
    await first;
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("releases the lane when the wait is aborted", async () => {
    const fetcher = vi.fn().mockImplementation(async () => ok());
    const controller = new AbortController();
    await bitgetQuote(body, { credentials, timeoutMs: 5_000, fetcher, now });
    await expect(bitgetQuote(body, {
      credentials, timeoutMs: 5_000, fetcher, now, signal: controller.signal,
      sleep: async (_ms: number, signal?: AbortSignal) => {
        controller.abort();
        if (signal?.aborted) throw new BitgetQuoteError("aborted", "Bitget request aborted");
      },
    })).rejects.toMatchObject({ reason: "aborted" });
    const slept: number[] = [];
    await bitgetQuote(body, {
      credentials, timeoutMs: 5_000, fetcher, now,
      sleep: async (ms: number) => { slept.push(ms); clock += ms; },
    });
    expect(slept).toEqual([BITGET_MIN_INTERVAL_MS]);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("logs a local interval rejection apart from Bitget HTTP 429", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const fetcher = vi.fn()
      .mockResolvedValueOnce(ok())
      .mockResolvedValueOnce(json({}, 429));
    await bitgetQuote(body, { credentials, timeoutMs: 5_000, fetcher, now });
    await expect(bitgetQuote(body, { credentials, timeoutMs: 100, fetcher, now })).rejects.toMatchObject({
      reason: "rate_limited", detail: { limiter: "local" },
    });
    clock += BITGET_MIN_INTERVAL_MS;
    await expect(bitgetQuote(body, { credentials, timeoutMs: 5_000, fetcher, now })).rejects.toMatchObject({
      reason: "rate_limited", detail: { limiter: "upstream", status: 429 },
    });
    const lines = info.mock.calls.map((call) => JSON.parse(String(call[0])) as { detail?: string; httpStatus?: number | null; reason?: string });
    expect(lines[0]).toEqual({ bitgetRateLimit: true, reason: "rate_limited", detail: "local", httpStatus: null });
    expect(lines[1]).toEqual({ bitgetRateLimit: true, reason: "rate_limited", detail: "upstream", httpStatus: 429 });
    info.mockRestore();
  });

  it.each([
    ["HTTP 429", () => json({}, 429), "rate_limited"],
    ["HTTP 500", () => json({}, 500), "http"],
    ["API error code", () => json({ status: 1, error_code: 80012, msg: "quote failed" }), "api_error"],
    ["token-unit amount", () => json({ status: 0, data: { toAmount: "5.12" } }), "invalid_response"],
    ["zero output", () => ok("0"), "invalid_response"],
    ["non-JSON", () => new Response("<html>", { status: 200 }), "invalid_response"],
  ] as const)("maps %s to %s", async (_label, response, reason) => {
    const fetcher = vi.fn().mockResolvedValue(response());
    await expect(bitgetQuote(body, { credentials, timeoutMs: 1_000, fetcher, now })).rejects.toMatchObject({ reason });
  });

  it("maps a network failure and a timeout", async () => {
    await expect(bitgetQuote(body, { credentials, timeoutMs: 1_000, fetcher: vi.fn().mockRejectedValue(new TypeError("fetch failed")), now }))
      .rejects.toMatchObject({ reason: "network" });
    clock += BITGET_MIN_INTERVAL_MS;
    const hang = vi.fn((_url: unknown, init: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init.signal!.addEventListener("abort", () => reject(init.signal!.reason));
    }));
    await expect(bitgetQuote(body, { credentials, timeoutMs: 20, fetcher: hang as unknown as typeof fetch, now })).rejects.toMatchObject({ reason: "timeout" });
  });
});

describe("createBitgetQuoteProvider", () => {
  const feeWallet = Keypair.generate().publicKey.toBase58();
  beforeEach(() => { vi.stubEnv("SOFINANCE_FEE_WALLET", feeWallet); vi.stubEnv("SOFINANCE_FEE_BPS", "10"); });

  it("quotes the full input with partner feeRate 0.001 paid to the main fee wallet", async () => {
    const fetcher = vi.fn().mockResolvedValue(ok("700"));
    const quote = await createBitgetQuoteProvider(credentials, { timeoutMs: 1_000, fetcher, now })
      .quote({ inputMint: USDC, outputMint: NVDAX, amount: 1_000_000_000n, feeBps: 10 });
    expect(JSON.parse(fetcher.mock.calls[0]![1].body)).toMatchObject({
      fromAmount: "1000000000", feeRate: 0.001, feeRecipientEnabled: true, feeRecipientAddress: feeWallet, amountUnit: "wei",
    });
    expect(quote).toEqual({ provider: "bitget", inAmount: 1_000_000_000n, outAmount: 700n, executable: true, priceImpactPct: null, market: "bgw.aggregator" });
  });

  it("fails closed without a fee wallet and does not call Bitget", async () => {
    vi.stubEnv("SOFINANCE_FEE_WALLET", "");
    const fetcher = vi.fn();
    await expect(createBitgetQuoteProvider(credentials, { timeoutMs: 1_000, fetcher, now }).quote({ inputMint: USDC, outputMint: NVDAX, amount: 1_000_000n, feeBps: 10 }))
      .rejects.toMatchObject({ reason: "not_configured" });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("refuses without credentials and never calls the API", async () => {
    const fetcher = vi.fn();
    await expect(createBitgetQuoteProvider(null, { timeoutMs: 1_000, fetcher, now }).quote({ inputMint: USDC, outputMint: NVDAX, amount: 1n, feeBps: 10 }))
      .rejects.toBeInstanceOf(BitgetQuoteError);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("lets one quote and one order share a moment; a second quote is rejected when the wait does not fit the timeout", async () => {
    const fetcher = vi.fn().mockImplementation(() => Promise.resolve(ok()));
    const orderBody: BitgetSwapBody = {
      ...body, fromAddress: feeWallet, toAddress: feeWallet, market: "bgwaggregator", slippage: 0.5,
      toMinAmount: "1", requestMod: "rich", solTxVersion: "v0",
    };
    await bitgetQuote(body, { credentials, timeoutMs: 1_000, fetcher, now });
    await bitgetSwapOrderPayload(orderBody, { credentials, timeoutMs: 1_000, fetcher, now });
    await expect(bitgetQuote(body, { credentials, timeoutMs: 1_000, fetcher, now })).rejects.toMatchObject({
      reason: "rate_limited", detail: { limiter: "local" },
    });
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(String(fetcher.mock.calls[1]![0])).toBe(`https://bopenapi.bgwapi.io${BITGET_SWAP_PATH}`);
  });

  it("rejects a quote Bitget expects to revert", async () => {
    const fetcher = vi.fn().mockResolvedValue(ok("700", { estimateRevert: true }));
    await expect(createBitgetQuoteProvider(credentials, { timeoutMs: 1_000, fetcher, now }).quote({ inputMint: USDC, outputMint: NVDAX, amount: 10_000n, feeBps: 10 }))
      .rejects.toMatchObject({ reason: "invalid_response" });
  });
});
