import { describe, expect, it } from "vitest";
import { mcpBrowserCorsAllowed } from "./mcp-browser-cors";

describe("mcpBrowserCorsAllowed", () => {
  it("allows the MCP handshake and the four desk read tools, including the pools_list alias", () => {
    expect(mcpBrowserCorsAllowed("initialize")).toBe(true);
    expect(mcpBrowserCorsAllowed("tools/list")).toBe(true);
    expect(mcpBrowserCorsAllowed("tools/call", "pools_list")).toBe(true);
    expect(mcpBrowserCorsAllowed("tools/call", "list_rwa_pairs")).toBe(true);
    expect(mcpBrowserCorsAllowed("tools/call", "suggest_range")).toBe(true);
  });

  it("does not open write, prepare, submit, or other public tools to cross-origin reads", () => {
    expect(mcpBrowserCorsAllowed("tools/call", "lp_open_prepare")).toBe(false);
    expect(mcpBrowserCorsAllowed("tools/call", "lp_open_submit")).toBe(false);
    expect(mcpBrowserCorsAllowed("tools/call", "build_add_liquidity_tx")).toBe(false);
    expect(mcpBrowserCorsAllowed("tools/call", "positions_list")).toBe(false);
    expect(mcpBrowserCorsAllowed("resources/list")).toBe(false);
  });
});
