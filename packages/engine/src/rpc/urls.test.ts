import { afterEach, describe, expect, it, vi } from "vitest";
import { rpcConnection, resetRpcRuntime } from "./index";
import { resolveProviderPair } from "./providers";
import { PUBLIC_SOLANA_RPC_URL, resetInvalidRpcSchemeWarning, usableRpcEndpoint } from "./urls";

afterEach(() => {
  resetInvalidRpcSchemeWarning();
  resetRpcRuntime();
  vi.restoreAllMocks();
});

describe("usableRpcEndpoint", () => {
  it("accepts http(s) and trims", () => {
    expect(usableRpcEndpoint(" https://rpc.example/path ")).toBe("https://rpc.example/path");
    expect(usableRpcEndpoint("http://127.0.0.1:8899")).toBe("http://127.0.0.1:8899");
  });

  it("treats blank as unset and does not warn", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect(usableRpcEndpoint(undefined)).toBeNull();
    expect(usableRpcEndpoint("")).toBeNull();
    expect(usableRpcEndpoint("   ")).toBeNull();
    expect(warn).not.toHaveBeenCalled();
  });

  it("rejects a missing or non-http scheme, warns once, and never logs the URL", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const secret = "wss://secret-host.example/v2/SUPERSECRET";
    expect(usableRpcEndpoint(secret)).toBeNull();
    expect(usableRpcEndpoint("api.mainnet-beta.solana.com")).toBeNull();
    expect(usableRpcEndpoint("ftp://rpc.example")).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
    const payload = String(warn.mock.calls[0]?.[0]);
    expect(payload).toContain("RPC URL must start with http:");
    expect(payload).not.toContain("secret-host");
    expect(payload).not.toContain("SUPERSECRET");
    expect(payload).not.toContain("wss://");
    expect(payload).not.toContain("ftp://");
    expect(payload).not.toContain("api.mainnet-beta");
  });

  it("skips a retired host without a scheme warning", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect(usableRpcEndpoint("https://rpc.solami.dev/abc")).toBeNull();
    expect(warn).not.toHaveBeenCalled();
  });
});

describe("resolveProviderPair scheme fallback", () => {
  it("falls back to the public RPC when SOLANA_RPC_URL is not http(s)", () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const pair = resolveProviderPair({ SOLANA_RPC_URL: "wss://secret-host.example/v2/SUPERSECRET" });
    expect(pair.primary.endpoint).toBe(PUBLIC_SOLANA_RPC_URL);
    expect(pair.fallback).toBeNull();
  });

  it("keeps a valid dedicated URL as primary with public as fallback", () => {
    const dedicated = "https://dedicated.example/rpc";
    const pair = resolveProviderPair({ SOLANA_RPC_URL: dedicated });
    expect(pair.primary.endpoint).toBe(dedicated);
    expect(pair.fallback?.endpoint).toBe(PUBLIC_SOLANA_RPC_URL);
  });
});

describe("rpcConnection scheme fallback", () => {
  it("does not throw TypeError when SOLANA_RPC_URL has no http(s) scheme", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect(() => rpcConnection({ SOLANA_RPC_URL: "wss://secret-host.example/v2/SUPERSECRET" })).not.toThrow();
    const payload = warn.mock.calls.map((call) => String(call[0])).join("\n");
    expect(payload).toContain("RPC URL must start with http:");
    expect(payload).not.toContain("SUPERSECRET");
    expect(payload).not.toContain("secret-host");
  });
});
