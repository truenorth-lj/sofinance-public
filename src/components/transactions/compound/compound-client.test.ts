import { afterEach, describe, expect, it } from "vitest";
import { setFetchReplay } from "@/lib/test-support/offline-fetch";
import { ApiRequestError } from "@/lib/public-error";
import { apiErrorCode, post } from "./compound-client";

let restore: (() => void) | undefined;
afterEach(() => restore?.());

function serve(response: Response) {
  restore = setFetchReplay(async () => response);
}

describe("compound-client post", () => {
  it("returns a normal 200 JSON body", async () => {
    serve(Response.json({ signature: "sig", status: "pending" }));
    await expect(post<{ signature: string }>("/api/compound-confirm", { wallet: "W" })).resolves.toEqual({ signature: "sig", status: "pending" });
  });

  it("surfaces a normal JSON error response with its code and sent flag", async () => {
    serve(Response.json({ error: "Solana RPC is busy", sent: false, code: "rpc_unavailable" }, { status: 503 }));
    const error = await post("/api/compound-prepare", { wallet: "W" }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiRequestError);
    expect(error).toMatchObject({ message: "Solana RPC is busy", sent: false, status: 503 });
    expect(apiErrorCode(error)).toBe("rpc_unavailable");
  });

  it("turns a 502 HTML prepare response into a structured retryable error, not a JSON SyntaxError", async () => {
    serve(new Response("<!DOCTYPE html><html><body>Bad gateway</body></html>", { status: 502, headers: { "Content-Type": "text/html" } }));
    const error = await post("/api/compound-prepare", { wallet: "W" }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiRequestError);
    expect(error).not.toBeInstanceOf(SyntaxError);
    expect(error).toMatchObject({ sent: false, status: 502 });
    expect((error as Error).message).toMatch(/HTTP 502/);
    expect((error as Error).message).toMatch(/temporarily unavailable/);
    expect((error as Error).message).toMatch(/safe to retry/);
    expect((error as Error).message).not.toMatch(/Unexpected token/);
  });

  it("turns an empty non-JSON prepare response into a structured error with the HTTP status", async () => {
    serve(new Response("", { status: 502 }));
    const error = await post("/api/compound-prepare", { wallet: "W" }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiRequestError);
    expect(error).toMatchObject({ sent: false, status: 502 });
    expect((error as Error).message).toMatch(/HTTP 502/);
  });

  it("keeps a confirm 502 HTML failure as submission-unknown", async () => {
    serve(new Response("<!DOCTYPE html>", { status: 502, headers: { "Content-Type": "text/html" } }));
    const error = await post("/api/compound-confirm", { wallet: "W" }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiRequestError);
    expect((error as ApiRequestError).sent).toBeUndefined();
    expect((error as Error).message).toMatch(/submitted is unknown/);
  });
});
