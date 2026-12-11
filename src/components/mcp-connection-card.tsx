"use client";

import { McpConnectionDetails } from "./mcp-connection/mcp-connection-details";
import { McpSignPrompt, McpTokenError, McpTokenPending } from "./mcp-connection/mcp-token-status";
import { useMcpConnection } from "./mcp-connection/use-mcp-connection";

interface McpConnectionCardProps {
  wallet: string;
}

/** Wallet-signed MCP token for AI agents. State lives in `useMcpConnection`; this only picks the panel. */
export function McpConnectionCard({ wallet }: McpConnectionCardProps) {
  const mcp = useMcpConnection(wallet);
  const generate = () => void mcp.generateToken();

  const { view } = mcp;
  switch (view.kind) {
    case "pending":
      return <McpTokenPending signing={view.signing} />;
    case "error":
      return <McpTokenError error={view.error} onRetry={generate} />;
    case "sign-prompt":
      return <McpSignPrompt onSign={generate} />;
    case "ready":
      return (
        <McpConnectionDetails
          expiresIn={mcp.expiresIn}
          httpConfigJson={mcp.httpConfigJson}
          shimConfigJson={mcp.shimConfigJson}
          copied={mcp.copied}
          onCopy={(text) => void mcp.copyToClipboard(text)}
        />
      );
  }
}
