import { describe, expect, it } from "vitest";
import { ApiJsonError, apiJsonFailureMessage, apiJsonStepFromPath, readApiJson } from "./read-api-json";

const html502 = () => new Response("<!DOCTYPE html><html><body>Bad gateway</body></html>", {
  status: 502, headers: { "Content-Type": "text/html" },
});

describe("readApiJson", () => {
  it("returns a normal 200 JSON body", async () => {
    await expect(readApiJson(Response.json({ ok: true, signature: "sig" }), "prepare")).resolves.toEqual({ ok: true, signature: "sig" });
  });

  it("returns a normal JSON error body so the caller can read error, sent and code", async () => {
    const body = { error: "Pool is paused", sent: false, code: "POOL_PAUSED" };
    await expect(readApiJson(Response.json(body, { status: 422 }), "prepare")).resolves.toEqual(body);
  });

  it("surfaces a 422 JSON simulation rejection instead of the generic unavailable copy", async () => {
    const body = {
      error: "Byreal rejected this deposit because the pool price moved near the position's range boundary, so the required token amount exceeded the deposit cap. Nothing was sent.",
      code: "SIMULATION_REJECTED",
    };
    await expect(readApiJson(Response.json(body, { status: 422 }), "prepare")).resolves.toEqual(body);
    const html = await readApiJson(new Response("<html>no</html>", { status: 422 }), "prepare").catch((caught: unknown) => caught);
    expect(html).toBeInstanceOf(ApiJsonError);
    expect((html as Error).message).toMatch(/HTTP 422/);
    expect((html as Error).message).not.toMatch(/temporarily unavailable/);
  });

  it("turns a 502 HTML page into a structured error with the status, not a JSON SyntaxError", async () => {
    const error = await readApiJson(html502(), "prepare").catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiJsonError);
    expect(error).not.toBeInstanceOf(SyntaxError);
    expect(error).toMatchObject({
      name: "ApiJsonError", status: 502, step: "prepare", sent: false,
      message: apiJsonFailureMessage(502, "prepare"),
    });
    expect((error as Error).message).toMatch(/HTTP 502/);
    expect((error as Error).message).toMatch(/temporarily unavailable/);
    expect((error as Error).message).toMatch(/safe to retry/);
  });

  it("turns an empty non-JSON body into a structured error with the status", async () => {
    const error = await readApiJson(new Response("", { status: 503 }), "prepare").catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiJsonError);
    expect(error).toMatchObject({ status: 503, sent: false });
    expect((error as Error).message).toMatch(/HTTP 503/);
  });

  it("leaves send and confirm failures as submission-unknown, never safe-to-retry", async () => {
    for (const step of ["send", "confirm"] as const) {
      const error = await readApiJson(html502(), step).catch((caught: unknown) => caught);
      expect(error).toMatchObject({ status: 502, step, sent: undefined });
      expect((error as Error).message).toMatch(/submitted is unknown/);
      expect((error as Error).message).not.toMatch(/safe to retry/);
    }
  });
});

describe("apiJsonStepFromPath", () => {
  it("treats prepare and read routes as prepare, broadcast as send, and confirm as confirm", () => {
    expect(apiJsonStepFromPath("/api/compound-prepare")).toBe("prepare");
    expect(apiJsonStepFromPath("/api/dex/meteora-dlmm/compound")).toBe("prepare");
    expect(apiJsonStepFromPath("/api/compound-cleanup-prepare")).toBe("prepare");
    expect(apiJsonStepFromPath("/api/compound-cleanup-broadcast")).toBe("send");
    expect(apiJsonStepFromPath("/api/compound-confirm")).toBe("confirm");
    expect(apiJsonStepFromPath("/api/compound-cleanup-confirm")).toBe("confirm");
  });
});
