/** Public Solana mainnet RPC used only when no dedicated endpoint is configured. */
export const PUBLIC_SOLANA_RPC_URL = "https://api.mainnet-beta.solana.com";

/**
 * Hosts of retired RPC vendors. An endpoint on one of these hosts (or a subdomain), whether from
 * SOLANA_RPC_URL or a SOLANA_RPC_PROVIDERS entry (literal or `$VAR`), is skipped exactly like an
 * unset `$VAR`, so a stale env entry can never route traffic there. Delete an entry once no
 * deployment's env references that host any more.
 */
export const RETIRED_RPC_HOSTS: readonly string[] = ["solami.dev"];

/** True for an endpoint on a retired RPC host. Never throws. */
export function isRetiredRpcEndpoint(endpoint: string): boolean {
  try {
    const hostname = new URL(endpoint).hostname.toLowerCase();
    return RETIRED_RPC_HOSTS.some((host) => hostname === host || hostname.endsWith(`.${host}`));
  } catch {
    return false;
  }
}

/** HTTP(S) scheme required by @solana/web3.js `Connection`. Case-insensitive. */
const HTTP_RPC_SCHEME = /^https?:\/\//i;

let warnedInvalidRpcScheme = false;

/** Key-free warning; never includes the URL or any secret. Once per process. */
function warnInvalidRpcScheme(): void {
  if (warnedInvalidRpcScheme) return;
  warnedInvalidRpcScheme = true;
  // eslint-disable-next-line no-console -- config errors never include URLs or keys
  console.warn(JSON.stringify({ rpc: true, config: "invalid", message: "RPC URL must start with http: or https:" }));
}

/** Test-only: allow the scheme warning to fire again. */
export function resetInvalidRpcSchemeWarning(): void {
  warnedInvalidRpcScheme = false;
}

/**
 * Trim and accept an RPC endpoint only when it is http(s) and not a retired vendor host.
 * Blank, missing scheme (or `wss:`), and retired hosts are treated as unset so callers can
 * fall back to the public RPC. Never throws. Never logs the URL value.
 */
export function usableRpcEndpoint(raw: string | undefined | null): string | null {
  const endpoint = raw?.trim() || null;
  if (!endpoint) return null;
  if (!HTTP_RPC_SCHEME.test(endpoint)) {
    warnInvalidRpcScheme();
    return null;
  }
  if (isRetiredRpcEndpoint(endpoint)) return null;
  return endpoint;
}
