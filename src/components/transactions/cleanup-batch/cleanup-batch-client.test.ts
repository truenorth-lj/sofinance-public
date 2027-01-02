import { afterEach, describe, expect, it } from "vitest";
import { setFetchReplay } from "@/lib/test-support/offline-fetch";
import { ApiRequestError } from "@/lib/public-error";
import { broadcastSignedCleanup, confirmCleanupTransaction, prepareCleanupBatch, refreshCleanupBatch } from "./cleanup-batch-client";
import type { CleanupBatchPreparedTransaction } from "@/lib/compound-cleanup-batch-types";
import type { CleanupBatchTransaction } from "@/lib/compound-cleanup-batch-attempt";

let restore: (() => void) | undefined;
afterEach(() => restore?.());

function serve(response: Response) {
  restore = setFetchReplay(async () => response);
}

const html502 = () => new Response("<!DOCTYPE html><html><body>Bad gateway</body></html>", {
  status: 502, headers: { "Content-Type": "text/html" },
});

const preparedItem = {
  summary: { compoundAccounts: [] }, permit: "p", unsignedTransaction: "dHg=",
} as unknown as CleanupBatchPreparedTransaction;

const cleanupTx = { signature: "sig", summary: { compoundAccounts: [] }, status: "pending" } as unknown as CleanupBatchTransaction;

describe("cleanup-batch-client", () => {
  it("posts the prepared batch to the refresh route and returns the restamped body", async () => {
    const bodies: unknown[] = [];
    restore = setFetchReplay(async (input, init) => {
      bodies.push({ url: String(input), body: JSON.parse(String(init?.body)) });
      return Response.json({ wallet: "W", alreadyClosed: [], transactions: [preparedItem], blockhashFetchedAt: 9 });
    });
    await expect(refreshCleanupBatch("W", { wallet: "W", alreadyClosed: [], transactions: [preparedItem] }))
      .resolves.toMatchObject({ blockhashFetchedAt: 9 });
    expect(bodies).toEqual([{ url: "/api/compound-cleanup-refresh", body: { wallet: "W", alreadyClosed: [], transactions: [preparedItem] } }]);
  });

  it("returns a normal 200 JSON prepare body", async () => {
    serve(Response.json({ wallet: "W", transactions: [], alreadyClosed: [] }));
    await expect(prepareCleanupBatch("W", [])).resolves.toEqual({ wallet: "W", transactions: [], alreadyClosed: [] });
  });

  it("surfaces a normal JSON error response", async () => {
    serve(Response.json({ error: "Cleanup is busy", sent: false }, { status: 503 }));
    const error = await prepareCleanupBatch("W", []).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiRequestError);
    expect(error).toMatchObject({ message: "Cleanup is busy", sent: false });
  });

  it("turns a 502 HTML prepare response into a structured retryable error, not a JSON SyntaxError", async () => {
    serve(html502());
    const error = await prepareCleanupBatch("W", []).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiRequestError);
    expect(error).not.toBeInstanceOf(SyntaxError);
    expect(error).toMatchObject({ sent: false });
    expect((error as Error).message).toMatch(/HTTP 502/);
    expect((error as Error).message).toMatch(/safe to retry/);
  });

  it("turns an empty non-JSON prepare response into a structured error", async () => {
    serve(new Response("", { status: 503 }));
    const error = await prepareCleanupBatch("W", []).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiRequestError);
    expect(error).toMatchObject({ sent: false });
    expect((error as Error).message).toMatch(/HTTP 503/);
  });

  it("keeps a broadcast 502 HTML failure as submission-unknown so cleanup does not treat it as unsent", async () => {
    serve(html502());
    const error = await broadcastSignedCleanup("W", preparedItem, { signature: "sig", signedTransaction: "dHg=" }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiRequestError);
    expect((error as ApiRequestError).sent).toBeUndefined();
    expect((error as Error).message).toMatch(/submitted is unknown/);
  });

  it("keeps a confirm empty-body failure as submission-unknown", async () => {
    serve(new Response("not json", { status: 502 }));
    const error = await confirmCleanupTransaction("W", cleanupTx).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiRequestError);
    expect((error as ApiRequestError).sent).toBeUndefined();
    expect((error as Error).message).toMatch(/HTTP 502/);
  });
});
