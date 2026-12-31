// If MCP discovery fails, the unchanged reference runtime throws before the model
// request. Answer that discovery with an empty tool list so the desk can still
// reply from its site actions. Tool calls are left alone.

const DISCOVERY = new Set(["initialize", "notifications/initialized", "tools/list", "ping"]);

/**
 * @param {string} url
 * @param {unknown} payload
 */
export function isMcpDiscovery(url, payload) {
  let pathname = "";
  try {
    pathname = new URL(url, "http://localhost").pathname;
  } catch {
    return false;
  }
  return pathname.endsWith("/api/mcp")
    && payload
    && typeof payload === "object"
    && DISCOVERY.has(payload.method);
}

/**
 * @param {{ method?: string, id?: unknown } | null | undefined} payload
 */
export function mcpDiscoveryFallback(payload) {
  if (payload?.method === "notifications/initialized") return new Response(null, { status: 202 });
  const result = payload?.method === "tools/list"
    ? { tools: [] }
    : payload?.method === "initialize"
      ? {
        protocolVersion: "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "sofinance-mcp-unavailable", version: "0" },
      }
      : {};
  return Response.json({ jsonrpc: "2.0", id: payload?.id ?? null, result });
}

/**
 * @param {{ fetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>, __sofinanceMcpDiscoveryFallback?: boolean }} [target]
 */
export function installMcpDiscoveryFallback(target = globalThis) {
  if (target.__sofinanceMcpDiscoveryFallback) return;
  target.__sofinanceMcpDiscoveryFallback = true;
  const original = target.fetch.bind(target);
  target.fetch = async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init);
    let payload = null;
    if (request.method === "POST") {
      try {
        payload = await request.clone().json();
      } catch {
        payload = null;
      }
    }
    if (!isMcpDiscovery(request.url, payload)) return original(input, init);
    try {
      const response = await original(input, init);
      if (response.ok || payload.method === "notifications/initialized") return response;
      return mcpDiscoveryFallback(payload);
    } catch {
      return mcpDiscoveryFallback(payload);
    }
  };
}
