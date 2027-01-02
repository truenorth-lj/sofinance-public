import { describe, expect, it } from "vitest";
import { ThrottleGate } from "../range-apr/throttle-gate";
import { geckoGatedJson } from "./gecko-fetch";

const URL_ = "https://api.geckoterminal.com/api/v2/networks/solana/pools/p";
const noWait = async (ms: number) => { void ms; };
const gate = () => new ThrottleGate({ minSpacingMs: 0, sleep: noWait });
const retry = { sleep: noWait };
const respond = (...statuses: number[]) => {
  const calls: Array<{ url: string; headers: Headers }> = [];
  const impl: typeof fetch = async (input, init) => {
    calls.push({ url: String(input), headers: new Headers(init?.headers) });
    const status = statuses[Math.min(calls.length - 1, statuses.length - 1)]!;
    return new Response(JSON.stringify({ data: { ok: status === 200 } }), { status, headers: status === 429 ? { "Retry-After": "30" } : {} });
  };
  return { impl, calls };
};

describe("geckoGatedJson", () => {
  it("returns the body on success, with the User-Agent the upstream expects", async () => {
    const { impl, calls } = respond(200);
    expect(await geckoGatedJson(impl, URL_, { gate: gate(), retry })).toEqual({ ok: true, body: { data: { ok: true } } });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.headers.get("user-agent")).toMatch(/SoFinance/);
  });

  it("retries a transient failure once inside the gate slot", async () => {
    const { impl, calls } = respond(503, 200);
    expect(await geckoGatedJson(impl, URL_, { gate: gate(), retry })).toMatchObject({ ok: true });
    expect(calls).toHaveLength(2);
  });

  it("does not retry a 404, and gives up after two attempts on a persistent 5xx", async () => {
    const missing = respond(404);
    expect(await geckoGatedJson(missing.impl, URL_, { gate: gate(), retry })).toMatchObject({ ok: false, status: 404 });
    expect(missing.calls).toHaveLength(1);
    const down = respond(503);
    expect(await geckoGatedJson(down.impl, URL_, { gate: gate(), retry })).toMatchObject({ ok: false, status: 503 });
    expect(down.calls).toHaveLength(2);
  });

  it("opens the gate's cooldown on a 429 (no retry) and refuses the next call without touching the network", async () => {
    const shared = gate();
    const limited = respond(429);
    expect(await geckoGatedJson(limited.impl, URL_, { gate: shared, retry })).toMatchObject({ ok: false, status: 429 });
    expect(limited.calls).toHaveLength(1);
    expect(shared.blockedForMs()).toBeGreaterThan(0);
    const next = respond(200);
    const refused = await geckoGatedJson(next.impl, URL_, { gate: shared, retry });
    expect(refused).toMatchObject({ ok: false, reason: expect.stringMatching(/throttled \(429\); cooling down \d+s/) });
    expect(next.calls).toHaveLength(0);
  });

  it("a one-attempt gate (the cron's) never retries inside its slot", async () => {
    const cron = new ThrottleGate({ minSpacingMs: 0, sleep: noWait, maxAttempts: 1 });
    const { impl, calls } = respond(503, 200);
    expect(await geckoGatedJson(impl, URL_, { gate: cron, retry })).toMatchObject({ ok: false, status: 503 });
    expect(calls).toHaveLength(1);
  });

  it("turns a network error into a failed result instead of throwing", async () => {
    const impl: typeof fetch = async () => { throw new Error("fetch failed"); };
    expect(await geckoGatedJson(impl, URL_, { gate: gate(), retry })).toMatchObject({ ok: false, reason: "fetch failed" });
  });

  it("serialises concurrent calls on one shared gate", async () => {
    let inFlight = 0;
    let max = 0;
    const impl: typeof fetch = async () => {
      inFlight += 1;
      max = Math.max(max, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 20));
      inFlight -= 1;
      return new Response(JSON.stringify({ data: { ok: true } }), { status: 200 });
    };
    const shared = gate();
    await Promise.all([
      geckoGatedJson(impl, URL_, { gate: shared, retry }),
      geckoGatedJson(impl, `${URL_}/2`, { gate: shared, retry }),
      geckoGatedJson(impl, `${URL_}/3`, { gate: shared, retry }),
    ]);
    expect(max).toBe(1);
    expect(inFlight).toBe(0);
  });

  it("honours Retry-After when opening the cooldown", async () => {
    const now = 1_000;
    const shared = new ThrottleGate({ minSpacingMs: 0, minCooldownMs: 5_000, maxCooldownMs: 60_000, now: () => now, sleep: noWait });
    const limited = respond(429);
    expect(await geckoGatedJson(limited.impl, URL_, { gate: shared, retry })).toMatchObject({ ok: false, status: 429 });
    expect(shared.blockedForMs()).toBe(30_000);
  });
});
