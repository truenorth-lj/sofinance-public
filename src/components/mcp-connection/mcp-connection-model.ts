/**
 * Pure view model for the MCP connection card: the two client configs, the token lifetime label and which panel shows.
 * No React, no I/O.
 */

/**
 * Option B's `cwd`: a placeholder the user replaces with the folder of their local SoFinance MCP install (the stdio
 * shim runs from there with `npx tsx`). Generic on purpose: no machine path or project folder name.
 */
export const MCP_INSTALL_DIR_PLACEHOLDER = "<folder of your local SoFinance MCP install>";

/** The origin used when there is no `window` (server render). */
export const MCP_FALLBACK_APP_URL = "https://sofinancelab.xyz";

export const MCP_SIGN_UNSUPPORTED_ERROR =
  "Your wallet does not support message signing. Please use a different wallet or connection method.";

export const MCP_SIGN_REJECTED_ERROR = "Signature rejected by wallet. Please try again and approve the message.";

/** Option A: HTTP MCP with the bearer token in a header. */
type McpHttpConfig = {
  mcpServers: { sofinance: { url: string; headers: { Authorization: string } } };
};

/** Option B: the stdio shim, run from the local install, forwarding to the same endpoint. */
type McpShimConfig = {
  mcpServers: {
    sofinance: {
      command: string;
      args: string[];
      cwd: string;
      env: { SOFINANCE_MCP_URL: string; SOFINANCE_MCP_TOKEN: string };
    };
  };
};

/**
 * Which panel the card shows. In-flight wins over an error, an error wins over no token. While in flight, `signing`
 * tells the wallet-prompt step apart from the server round trips.
 */
export type McpCardView =
  | { kind: "pending"; signing: boolean }
  | { kind: "error"; error: string }
  | { kind: "sign-prompt" }
  | { kind: "ready" };

type McpCardState = { loading: boolean; signing: boolean; error: string | null; token: string | null };

export function mcpCardView({ loading, signing, error, token }: McpCardState): McpCardView {
  if (loading || signing) return { kind: "pending", signing };
  if (error) return { kind: "error", error };
  if (!token) return { kind: "sign-prompt" };
  return { kind: "ready" };
}

const mcpEndpointUrl = (appUrl: string) => `${appUrl}/api/mcp`;

export function buildMcpHttpConfig(token: string, appUrl: string): McpHttpConfig {
  return {
    mcpServers: {
      sofinance: {
        url: mcpEndpointUrl(appUrl),
        headers: {
          Authorization: `Bearer ${token}`,
        },
      },
    },
  };
}

export function buildMcpShimConfig(token: string, appUrl: string): McpShimConfig {
  return {
    mcpServers: {
      sofinance: {
        command: "npx",
        args: ["tsx", "src/mcp/remote-shim.ts"],
        cwd: MCP_INSTALL_DIR_PLACEHOLDER,
        env: {
          SOFINANCE_MCP_URL: mcpEndpointUrl(appUrl),
          SOFINANCE_MCP_TOKEN: token,
        },
      },
    },
  };
}

/** The copy-paste text: two-space JSON, or empty while there is no config. */
export function formatMcpConfigJson(config: McpHttpConfig | McpShimConfig | null): string {
  return config ? JSON.stringify(config, null, 2) : "";
}

/** Whole hours until `expiresAt` (ms), floored and never negative; 0 when there is no expiry. */
export function mcpTokenHoursLeft(expiresAt: number | null, now: number): number {
  return expiresAt ? Math.max(0, Math.floor((expiresAt - now) / 1000 / 60 / 60)) : 0;
}

/** A wallet rejection becomes the retry hint; anything else is passed through unchanged. */
export function mcpSignFailure(signError: unknown): unknown {
  if (signError instanceof Error && signError.message.includes("rejected")) {
    return new Error(MCP_SIGN_REJECTED_ERROR);
  }
  return signError;
}

export function mcpErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
