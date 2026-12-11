import { describe, expect, it } from "vitest";
import {
  buildMcpHttpConfig, buildMcpShimConfig, formatMcpConfigJson, MCP_INSTALL_DIR_PLACEHOLDER, MCP_SIGN_REJECTED_ERROR, mcpCardView,
  mcpErrorMessage, mcpSignFailure, mcpTokenHoursLeft,
} from "./mcp-connection-model";

const HOUR = 60 * 60 * 1000;

describe("mcp connection model: which panel shows", () => {
  const base = { loading: false, signing: false, error: null, token: null };
  it("in flight wins over an error and a token; signing marks the wallet step", () => {
    expect(mcpCardView({ ...base, loading: true, error: "x", token: "t" })).toEqual({ kind: "pending", signing: false });
    expect(mcpCardView({ ...base, signing: true })).toEqual({ kind: "pending", signing: true });
    expect(mcpCardView({ ...base, loading: true, signing: true })).toEqual({ kind: "pending", signing: true });
  });
  it("an error wins over a token, and no token asks for a signature", () => {
    expect(mcpCardView({ ...base, error: "Rate limited", token: "t" })).toEqual({ kind: "error", error: "Rate limited" });
    expect(mcpCardView({ ...base, error: "" })).toEqual({ kind: "sign-prompt" });
    expect(mcpCardView(base)).toEqual({ kind: "sign-prompt" });
    expect(mcpCardView({ ...base, token: "t" })).toEqual({ kind: "ready" });
  });
});

describe("mcp connection model: configs", () => {
  it("Option A is the HTTP endpoint with the bearer token", () => {
    expect(formatMcpConfigJson(buildMcpHttpConfig("tok", "https://app.example"))).toBe(JSON.stringify({
      mcpServers: { sofinance: { url: "https://app.example/api/mcp", headers: { Authorization: "Bearer tok" } } },
    }, null, 2));
  });
  it("Option B runs the stdio shim from the local install placeholder, with the same endpoint and token", () => {
    expect(formatMcpConfigJson(buildMcpShimConfig("tok", "https://app.example"))).toBe(JSON.stringify({
      mcpServers: { sofinance: {
        command: "npx", args: ["tsx", "src/mcp/remote-shim.ts"], cwd: MCP_INSTALL_DIR_PLACEHOLDER,
        env: { SOFINANCE_MCP_URL: "https://app.example/api/mcp", SOFINANCE_MCP_TOKEN: "tok" },
      } },
    }, null, 2));
  });
  it("no config is empty text", () => {
    expect(formatMcpConfigJson(null)).toBe("");
  });
});

describe("mcp connection model: token lifetime and errors", () => {
  it("floors whole hours, never negative, 0 without an expiry", () => {
    expect(mcpTokenHoursLeft(24 * HOUR + HOUR - 1, 0)).toBe(24);
    expect(mcpTokenHoursLeft(1, 2 * HOUR)).toBe(0);
    expect(mcpTokenHoursLeft(null, 0)).toBe(0);
    expect(mcpTokenHoursLeft(0, -5 * HOUR)).toBe(0);
  });
  it("maps a wallet rejection to the retry hint and passes anything else through", () => {
    expect(mcpSignFailure(new Error("User rejected the request"))).toEqual(new Error(MCP_SIGN_REJECTED_ERROR));
    const other = new Error("boom");
    expect(mcpSignFailure(other)).toBe(other);
    expect(mcpSignFailure("rejected")).toBe("rejected");
  });
  it("reads the message of an Error, or stringifies anything else", () => {
    expect(mcpErrorMessage(new Error("Rate limited"))).toBe("Rate limited");
    expect(mcpErrorMessage("weird")).toBe("weird");
  });
});
