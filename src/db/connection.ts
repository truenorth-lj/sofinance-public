import { checkServerIdentity, type PeerCertificate } from "node:tls";
import { validateRwaTarget, type RwaDatabaseRole } from "./target";

/** Railway's self-signed Postgres leaf names only localhost and the private domain, never the proxy host. */
const pinnedServerIdentity = (_host: string, cert: PeerCertificate) => checkServerIdentity("localhost", cert);

/** A service's Railway private-network name, e.g. `postgres.railway.internal`. One label before the suffix. */
const RAILWAY_PRIVATE_HOST = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.railway\.internal$/;
const RAILWAY_PROXY_HOST = /^[a-z0-9-]+\.proxy\.rlwy\.net$/;
const POSTGRES_PORT = "5432";

/**
 * The runtime URL for a database configured through Railway's public TCP proxy, pointed at the same database through
 * Railway's private network instead (`privateHost`, port 5432): the credentials stay in the configured URL, only the
 * endpoint changes. Without `privateHost` the URL is returned untouched, so unsetting the variable is the rollback and
 * local / e2e runs keep the proxy. Refused for any other kind of URL, so a stray variable cannot redirect Neon.
 */
export function railwayPrivateRuntimeUrl(url: string, privateHost?: string): string {
  const host = privateHost?.trim().toLowerCase();
  if (!host) return url;
  if (!RAILWAY_PRIVATE_HOST.test(host)) throw new Error("Invalid RWA database private host");
  const target = new URL(url);
  if (!RAILWAY_PROXY_HOST.test(target.hostname.toLowerCase().replace(/\.$/, "")))
    throw new Error("RWA database private host applies only to a Railway proxy URL");
  target.hostname = host;
  target.port = POSTGRES_PORT;
  return target.href;
}

/**
 * postgres-js forwards URL query parameters into startup settings. Never forward user options.
 * `requireManaged` (Vercel / store mode "neon") admits a direct Neon endpoint, or a Railway TCP proxy
 * endpoint when `pinnedCaPem` is configured: that one is verified against the pinned CA only.
 */
export function rwaConnectionTarget(url: string, expectedRole: RwaDatabaseRole, requireManaged = false, pinnedCaPem?: string) {
  validateRwaTarget(url, expectedRole);
  const target = new URL(url);
  // PostgreSQL URLs preserve DNS case; a DNS root dot is equivalent too. Classify
  // the canonical hostname before either the TLS or direct-session decision.
  target.hostname = target.hostname.toLowerCase().replace(/\.$/, "");
  // postgres-js additionally decodes and splits comma-separated hosts. Accept a
  // single literal DNS/IPv4 hostname only; never classify a driver's host list
  // as a private legacy endpoint (including percent-encoded delimiters/dots).
  if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/.test(target.hostname))
    throw new Error("Invalid RWA database hostname");
  const neon = /^ep-[a-z0-9-]+(?:\.[a-z0-9-]+)*\.neon\.tech$/.test(target.hostname);
  const railway = RAILWAY_PROXY_HOST.test(target.hostname) || RAILWAY_PRIVATE_HOST.test(target.hostname);
  // The pin applies to the Railway endpoint only (public proxy or private network); Neon keeps system-root verification.
  const pinned = !!pinnedCaPem && railway;
  if ((requireManaged && !neon && !pinned) || target.hostname.split(".")[0]!.endsWith("-pooler") ||
    (neon && target.port && target.port !== "5432"))
    throw new Error("Use a direct Neon endpoint; pooled runtime and migration are not supported");
  const seen = new Set<string>();
  for (const [key, value] of target.searchParams) {
    if (seen.has(key) || !(
      (key === "sslmode" && ["require", "verify-full", "verify-ca"].includes(value)) ||
      (key === "channel_binding" && ["require", "prefer"].includes(value)) ||
      (key === "sslrootcert" && value === "system")
    )) throw new Error("Invalid RWA database connection options");
    seen.add(key);
  }
  // TLS is always CA + hostname verified on Neon, including URLs with sslmode=require.
  // postgres-js uses tls.connect; explicit servername also binds Node's default checkServerIdentity.
  // A pinned Railway endpoint always uses TLS: chain verified against that CA alone (no system roots),
  // then the leaf must be the Railway Postgres server certificate (SAN localhost).
  if (pinned) {
    target.search = "";
    return { url: target.href, ssl: { ca: pinnedCaPem, rejectUnauthorized: true, servername: target.hostname, checkServerIdentity: pinnedServerIdentity } };
  }
  const tlsRequired = neon || seen.has("sslmode") || seen.has("sslrootcert");
  target.search = "";
  return { url: target.href, ssl: tlsRequired ? { rejectUnauthorized: true, servername: target.hostname } : false as const };
}
