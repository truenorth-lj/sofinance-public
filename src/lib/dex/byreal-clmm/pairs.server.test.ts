import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { ThrottleGate } from "@/lib/range-apr/throttle-gate";
import { geckoPool } from "./pairs.server";

const POOL = "7u3Sxhz2dpBTk7P9fgsnTeHA1rv2Es5R5rewaW7iNJnN";
const MINT_A = "SPCXxcqXj6e5dJDVNovHN8744zkbhM2bYudU45BimGb";
const MINT_B = "Xs3oZwbHvqis4NYcf4YKWmEia2eC84wSiVrcYcTqpH8";
const noWait = async (ms: number) => { void ms; };
const gate = () => new ThrottleGate({ minSpacingMs: 0, sleep: noWait });
const retry = { sleep: noWait };
const body = {
  data: {
    attributes: { volume_usd: { h24: "336000" }, reserve_in_usd: "41000", base_token_price_usd: "2.1", quote_token_price_usd: "2.2", pool_created_at: "2026-12-01T00:00:00Z" },
    relationships: { base_token: { data: { id: `solana_${MINT_A}` } }, quote_token: { data: { id: `solana_${MINT_B}` } } },
  },
};
function respond(...statuses: number[]) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const impl: typeof fetch = async (input, init) => {
    calls.push({ url: String(input), init });
    const status = statuses[Math.min(calls.length - 1, statuses.length - 1)]!;
    return new Response(JSON.stringify(status === 200 ? body : { error: "no" }), { status });
  };
  return { impl, calls };
}

afterEach(() => vi.restoreAllMocks());

describe("Byreal geckoPool (shared GeckoTerminal gate, failures logged)", () => {
  it("reads volume, reserve and token prices", async () => {
    const { impl, calls } = respond(200);
    const pool = await geckoPool(POOL, impl, { gate: gate(), retry });
    expect(pool).toMatchObject({ volume24hUsd: 336_000, reserveUsd: 41_000 });
    expect(pool?.priceByMint.get(MINT_A)).toBe(2.1);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(`https://api.geckoterminal.com/api/v2/networks/solana/pools/${POOL}`);
  });

  it("retries a transient failure instead of reporting no data (the Byreal list's null TVL)", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { impl, calls } = respond(503, 200);
    expect(await geckoPool(POOL, impl, { gate: gate(), retry })).toMatchObject({ reserveUsd: 41_000 });
    expect(calls).toHaveLength(2);
    expect(log).not.toHaveBeenCalled();
  });

  it("goes through the shared gate: a 429 opens its cooldown, and the next read is refused without a request", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const shared = gate();
    const limited = respond(429);
    expect(await geckoPool(POOL, limited.impl, { gate: shared, retry })).toBeNull();
    expect(limited.calls).toHaveLength(1); // a 429 is not retried
    expect(shared.blockedForMs()).toBeGreaterThan(0);
    const next = respond(200);
    expect(await geckoPool(POOL, next.impl, { gate: shared, retry })).toBeNull();
    expect(next.calls).toHaveLength(0);
    expect(log).toHaveBeenCalledTimes(2);
  });

  it("logs a failure with the pool and the reason, and nothing that could be a secret", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { impl } = respond(500);
    expect(await geckoPool(POOL, impl, { gate: gate(), retry })).toBeNull();
    expect(log).toHaveBeenCalledTimes(1);
    const [message, detail] = log.mock.calls[0]!;
    expect(message).toBe("Byreal GeckoTerminal pool read failed");
    expect(detail).toMatchObject({ venue: "byreal-clmm", status: 500, reason: expect.stringContaining("500") });
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/user-agent|authorization|api[-_]?key|token=|secret/i);
  });

  it("asks the shared Data Cache to keep the body, so a 429 on revalidation still serves the last good one", async () => {
    const { impl, calls } = respond(200);
    await geckoPool(POOL, impl, { gate: gate(), retry });
    expect((calls[0]!.init as { next?: { revalidate?: number } }).next?.revalidate).toBeGreaterThan(0);
  });

  it("a request that was aborted reads as no data, not a throw", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const controller = new AbortController();
    controller.abort();
    const { impl } = respond(200);
    expect(await geckoPool(POOL, impl, { gate: gate(), signal: controller.signal, retry })).toBeNull();
  });
});
