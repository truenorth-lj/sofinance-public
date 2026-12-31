import { TOOL_ALIASES } from "./tool-definitions";

/**
 * Browser CORS for the hosted MCP. Handshake methods and the four read-only tools the
 * agentic desk calls may be read cross-origin. Write, prepare, submit, and the other
 * public tools stay without Access-Control-Allow-Origin, so a foreign page cannot read
 * those responses. Auth for token tools is unchanged.
 */
export const AGENT_BROWSER_MCP_TOOLS = [
  "pools_list",
  "pool_get_range_apr",
  "suggest_range",
  "list_base_stock_pools",
] as const;

export const MCP_BROWSER_CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept, Authorization, MCP-Protocol-Version, Mcp-Session-Id",
} as const;

const HANDSHAKE_METHODS = new Set(["initialize", "ping", "tools/list", "notifications/initialized"]);

/** True when a browser on another origin may read this MCP response. */
export function mcpBrowserCorsAllowed(method: unknown, toolName?: unknown): boolean {
  if (typeof method === "string" && HANDSHAKE_METHODS.has(method)) return true;
  if (method !== "tools/call" || typeof toolName !== "string") return false;
  const canonical = Object.hasOwn(TOOL_ALIASES, toolName)
    ? TOOL_ALIASES[toolName as keyof typeof TOOL_ALIASES]
    : toolName;
  return (AGENT_BROWSER_MCP_TOOLS as readonly string[]).includes(canonical);
}

/** Copy CORS headers onto a response the browser is allowed to read. */
export function withMcpBrowserCors<T extends Response>(response: T, allow: boolean): T {
  if (!allow) return response;
  for (const [key, value] of Object.entries(MCP_BROWSER_CORS_HEADERS)) {
    response.headers.set(key, value);
  }
  return response;
}
