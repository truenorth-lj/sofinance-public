import bs58 from "bs58";
import type { WalletConnection } from "../wallet-connection";
import { mcpSignFailure } from "./mcp-connection-model";

/** `GET /api/mcp-token`: the challenge message the wallet signs. */
type McpChallenge = { message: string };

/** `POST /api/mcp-token`: the short-lived token and its expiry (ms). */
type McpIssuedToken = { token: string; expiresAt: number };

type McpSignMessage = NonNullable<WalletConnection["signMessage"]>;

async function mcpTokenError(response: Response, fallback: string): Promise<Error> {
  const errorData = await response.json();
  return new Error(errorData.error || fallback);
}

export async function fetchMcpChallenge(wallet: string): Promise<McpChallenge> {
  const challengeResponse = await fetch(`/api/mcp-token?wallet=${encodeURIComponent(wallet)}`);
  if (!challengeResponse.ok) {
    throw await mcpTokenError(challengeResponse, "Failed to get challenge");
  }

  return await challengeResponse.json();
}

/** Signs the challenge with the wallet's ed25519 key and returns the base58 signature. */
export async function signMcpChallenge(signMessage: McpSignMessage, message: string): Promise<string> {
  const messageBytes = new TextEncoder().encode(message);
  let signatureBytes: Uint8Array;

  try {
    signatureBytes = await signMessage(messageBytes);
  } catch (signError) {
    throw mcpSignFailure(signError);
  }

  return bs58.encode(signatureBytes);
}

export async function exchangeMcpSignature(request: { wallet: string; message: string; signature: string }): Promise<McpIssuedToken> {
  const tokenResponse = await fetch("/api/mcp-token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      wallet: request.wallet,
      message: request.message,
      signature: request.signature,
    }),
  });

  if (!tokenResponse.ok) {
    throw await mcpTokenError(tokenResponse, "Failed to generate token");
  }

  return await tokenResponse.json();
}
