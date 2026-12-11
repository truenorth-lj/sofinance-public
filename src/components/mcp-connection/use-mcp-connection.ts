import { useCallback, useMemo, useState } from "react";
import { useWalletConnection } from "../wallet-connection";
import {
  buildMcpHttpConfig, buildMcpShimConfig, formatMcpConfigJson, MCP_FALLBACK_APP_URL, MCP_SIGN_UNSUPPORTED_ERROR, mcpCardView,
  mcpErrorMessage, mcpTokenHoursLeft, type McpCardView,
} from "./mcp-connection-model";
import { exchangeMcpSignature, fetchMcpChallenge, signMcpChallenge } from "./mcp-token-client";

type McpConnection = {
  view: McpCardView;
  /** Whole hours left on the token. */
  expiresIn: number;
  httpConfigJson: string;
  shimConfigJson: string;
  /** One flag for both Copy buttons, cleared 2 s after a copy. */
  copied: boolean;
  /** Challenge → wallet signature → token. Only ever runs from a click, never on render. */
  generateToken: () => Promise<void>;
  copyToClipboard: (text: string) => Promise<void>;
};

export function useMcpConnection(wallet: string): McpConnection {
  const { signMessage } = useWalletConnection();
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [expiresAt, setExpiresAt] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [signing, setSigning] = useState(false);

  const generateToken = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      setSigning(false);

      // WalletConnect session is not ownership proof — require an explicit ed25519 signature.
      if (!signMessage) {
        setError(MCP_SIGN_UNSUPPORTED_ERROR);
        setLoading(false);
        return;
      }

      // Step 1: Get challenge from server
      const challenge = await fetchMcpChallenge(wallet);

      // Step 2: Sign the challenge message
      setSigning(true);
      const signature = await signMcpChallenge(signMessage, challenge.message);
      setSigning(false);

      // Step 3: Submit signature to get token
      const data = await exchangeMcpSignature({ wallet, message: challenge.message, signature });
      setToken(data.token);
      setExpiresAt(data.expiresAt);
      setNow(Date.now());
    } catch (err) {
      setError(mcpErrorMessage(err));
    } finally {
      setLoading(false);
      setSigning(false);
    }
  }, [wallet, signMessage]);

  const appUrl = useMemo(
    () => (typeof window !== "undefined" ? window.location.origin : MCP_FALLBACK_APP_URL),
    []
  );

  const httpConfig = useMemo(() => (token ? buildMcpHttpConfig(token, appUrl) : null), [token, appUrl]);

  const shimConfig = useMemo(() => (token ? buildMcpShimConfig(token, appUrl) : null), [token, appUrl]);

  const httpConfigJson = useMemo(() => formatMcpConfigJson(httpConfig), [httpConfig]);

  const shimConfigJson = useMemo(() => formatMcpConfigJson(shimConfig), [shimConfig]);

  const expiresIn = useMemo(() => mcpTokenHoursLeft(expiresAt, now), [expiresAt, now]);

  async function copyToClipboard(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Silently fail - user can copy manually
    }
  }

  return {
    view: mcpCardView({ loading, signing, error, token }),
    expiresIn,
    httpConfigJson,
    shimConfigJson,
    copied,
    generateToken,
    copyToClipboard,
  };
}
