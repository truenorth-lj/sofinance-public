import { CANONICAL_SITE_URL } from "@/lib/public-urls";

/** Production MCP URL written into the committed network file. */
export const PRODUCTION_MCP_URL = `${CANONICAL_SITE_URL}/api/mcp`;

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1"]);

/**
 * Origin of the page that asked for the agent files.
 *
 * Loopback stays http, so a local production build can call its own MCP server.
 * Any other host is published as https. The reference runtime refuses a relative
 * MCP path, and `--local-site` does not rewrite the network's MCP URL.
 */
export function publishedOrigin(hostHeader: string | null): string | null {
  if (!hostHeader) return null;
  const host = hostHeader.trim().toLowerCase();
  const bracketed = host.startsWith("[");
  const hostname = bracketed ? host.slice(1, host.indexOf("]")) : host.replace(/:\d+$/, "");
  const shaped = bracketed
    ? /^\[[0-9a-f:]+\](?::\d+)?$/.test(host)
    : /^[a-z0-9.-]+(?::\d+)?$/.test(host);
  if (!shaped || hostname.length === 0) return null;
  const loopback = LOOPBACK_HOSTS.has(hostname);
  return `${loopback ? "http" : "https"}://${host}`;
}

/** Point the published MCP descriptor and closed peer list at this page's origin. */
export function publishedAgentFile(file: unknown, hostHeader: string | null, kind: "manifest" | "network"): unknown {
  const origin = publishedOrigin(hostHeader);
  if (!origin || origin === CANONICAL_SITE_URL) return file;
  if (kind === "manifest") return rewriteManifest(file, origin);
  return rewriteNetwork(file, origin);
}

function rewriteManifest(file: unknown, origin: string): unknown {
  if (!file || typeof file !== "object" || Array.isArray(file)) return file;
  const manifest = file as { allowed_peers?: unknown };
  const peers = Array.isArray(manifest.allowed_peers)
    ? manifest.allowed_peers.filter((peer): peer is string => typeof peer === "string")
    : [];
  if (!peers.includes(origin)) peers.push(origin);
  return { ...manifest, allowed_peers: peers };
}

function rewriteNetwork(file: unknown, origin: string): unknown {
  const mcpUrl = `${origin}/api/mcp`;
  return replaceMcpUrl(file, mcpUrl);
}

function replaceMcpUrl(value: unknown, mcpUrl: string): unknown {
  if (typeof value === "string") return value === PRODUCTION_MCP_URL ? mcpUrl : value;
  if (Array.isArray(value)) return value.map((item) => replaceMcpUrl(item, mcpUrl));
  if (!value || typeof value !== "object") return value;
  const next: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) next[key] = replaceMcpUrl(item, mcpUrl);
  return next;
}
