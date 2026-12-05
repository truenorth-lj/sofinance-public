import { afterEach, describe, expect, it, vi } from "vitest";
import { AddCheckRefusedError, fetchAddQuote } from "./client";

const body = { owner: "o", positionKey: "meteora-dlmm:p", input: { token: "t", amountRaw: "1" } };
const respond = (status: number, payload: unknown) => vi.stubGlobal("fetch", vi.fn(async () => Response.json(payload, { status })));
afterEach(() => vi.unstubAllGlobals());

describe("fetchAddQuote failures", () => {
  it("resolves the quote on success", async () => {
    respond(200, { depositMinimum: { token: "t", tooSmall: false, minimumRaw: "5" } });
    await expect(fetchAddQuote("meteora-dlmm", body)).resolves.toEqual({ depositMinimum: { token: "t", tooSmall: false, minimumRaw: "5" } });
  });

  it("a coded 4xx refusal rejects with the server's plain reason, marked as a refusal", async () => {
    respond(422, { error: "SOL can't be used to open a Meteora position yet. Use USDC or one of the pool's two tokens.", code: "INPUT_TOKEN_UNSUPPORTED" });
    const error = await fetchAddQuote("meteora-dlmm", body).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(AddCheckRefusedError);
    expect((error as Error).message).toContain("SOL can't be used");
  });

  it.each([
    [429, { error: "Too many requests. Please wait a minute.", code: "RATE_LIMITED" }],
    [503, { error: "Jupiter swap quotes are temporarily unavailable.", code: "jupiter_unavailable" }],
    [502, { error: "upstream", code: "UPSTREAM" }],
    [400, { error: "Invalid request", issues: [] }],
  ])("a %i is a retryable failure, not a refusal", async (status, payload) => {
    respond(status, payload);
    await expect(fetchAddQuote("meteora-dlmm", body)).rejects.not.toBeInstanceOf(AddCheckRefusedError);
  });

  it("no JSON answer is a retryable failure with the plain status line", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("bad gateway", { status: 504 })));
    const error = await fetchAddQuote("meteora-dlmm", body).catch((caught: unknown) => caught);
    expect(error).not.toBeInstanceOf(AddCheckRefusedError);
    expect((error as Error).message).toContain("504");
  });
});
