import { describe, expect, it, vi } from "vitest";
import { installMcpDiscoveryFallback, isMcpDiscovery, mcpDiscoveryFallback } from "../../../../public/agent/mcp-discovery.js";

function failingTarget() {
  const fetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response> = async () => {
    throw new Error("Failed to fetch");
  };
  return { fetch: vi.fn(fetch) };
}

describe("MCP discovery fallback", () => {
  it("recognizes only discovery calls to the hosted MCP path", () => {
    expect(isMcpDiscovery("http://localhost:3000/api/mcp", { method: "tools/list" })).toBe(true);
    expect(isMcpDiscovery("http://localhost:3000/api/mcp", { method: "tools/call" })).toBe(false);
    expect(isMcpDiscovery("http://localhost:3000/api/pools", { method: "tools/list" })).toBe(false);
  });

  it("answers a failed discovery with an empty tool list", async () => {
    const response = mcpDiscoveryFallback({ method: "tools/list", id: 4 });
    expect(await response.json()).toEqual({ jsonrpc: "2.0", id: 4, result: { tools: [] } });
  });

  it("lets the turn continue when discovery cannot be fetched", async () => {
    const target = failingTarget();
    installMcpDiscoveryFallback(target);
    const response = await target.fetch("http://localhost:3000/api/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }),
    });
    expect(response.ok).toBe(true);
    expect(await response.json()).toMatchObject({ result: { tools: [] } });
  });

  it("does not hide a failed tool call", async () => {
    const target = failingTarget();
    installMcpDiscoveryFallback(target);
    await expect(target.fetch("http://localhost:3000/api/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "pools_list" } }),
    })).rejects.toThrow("Failed to fetch");
  });
});
