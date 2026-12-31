import { CANONICAL_SITE_URL } from "@/lib/public-urls";

/** Production MCP URL written into the committed network file. */
export const PRODUCTION_MCP_URL = `${CANONICAL_SITE_URL}/api/mcp`;

/**
 * Published agent files keep the canonical production origin.
 * Callers must not rewrite allowed_peers or the MCP URL from the Host header.
 */
export function publishedAgentFile(file: unknown): unknown {
  return file;
}
