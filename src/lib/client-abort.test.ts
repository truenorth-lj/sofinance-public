import { describe, expect, it } from "vitest";
import { isClientAbortError } from "./client-abort";

const aborted = () => Object.assign(new Error(""), { name: "ResponseAborted" });

describe("isClientAbortError", () => {
  it("matches Next's ResponseAborted by name", () => {
    expect(isClientAbortError(aborted())).toBe(true);
  });

  it("matches it inside an RPC library's message and through a cause chain", () => {
    expect(isClientAbortError(new Error("failed to get info about account abc: ResponseAborted"))).toBe(true);
    expect(isClientAbortError(new Error("outer", { cause: new Error("middle", { cause: aborted() }) }))).toBe(true);
  });

  it("matches a bare string reason", () => {
    expect(isClientAbortError("ResponseAborted")).toBe(true);
  });

  it("does not treat our own aborts or timeouts as a client hang-up", () => {
    expect(isClientAbortError(Object.assign(new Error("This operation was aborted"), { name: "AbortError" }))).toBe(false);
    expect(isClientAbortError(Object.assign(new Error("signal timed out"), { name: "TimeoutError" }))).toBe(false);
    expect(isClientAbortError(new Error("ResponseAbortedLater"))).toBe(false);
  });

  it("is false for non-errors and ends on a cyclic cause", () => {
    expect(isClientAbortError(undefined)).toBe(false);
    expect(isClientAbortError(42)).toBe(false);
    const loop = new Error("loop");
    (loop as Error & { cause?: unknown }).cause = loop;
    expect(isClientAbortError(loop)).toBe(false);
  });
});
