import { protocolPoolReadPolicyFor, readProtocolPools } from "@/lib/dex";
import { apiError } from "@/lib/api-response";
import { snapshotError } from "@/lib/rwa-store";
import { getRwaConfig } from "@/lib/config/rwa-env";
import { NO_STORE_HEADERS } from "@/lib/http/no-store";

const CACHE_HEADERS = {
  "Cache-Control": "public, max-age=0, must-revalidate",
  "CDN-Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
} as const;

const PROTOCOL_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX_BATCH_PROTOCOLS = 16;

type ProtocolPoolFailure = { ok: false; status: number; error: string; code?: string };
type ProtocolPoolSuccess = { ok: true } & Record<string, unknown>;
type ProtocolPoolBatchEntry = ProtocolPoolSuccess | ProtocolPoolFailure;

/**
 * Read-only pool discovery for protocols that are not yet in `/api/rwa-pairs`.
 * - `?protocol=orca-whirlpool` (default), behind `ORCA_DISCOVERY_ENABLED`;
 * - `?protocol=uniswap-v4-rhc` (Uniswap v4 on Robinhood Chain), behind `RHC_UNIV4_DISCOVERY_ENABLED`; served from
 *   the cron's saved pool summaries (`rwa_pool_latest`, feed `uniswap-v4-rhc-v1`) when the RWA store is on;
 * - `?protocol=meteora-dlmm` (Meteora DLMM), behind `METEORA_DLMM_DISCOVERY_ENABLED`;
 * - `?protocols=orca-whirlpool,meteora-dlmm,...` returns a keyed map and isolates per-protocol failures.
 * Each module retains its existing discovery flag. Disabled or unknown protocols return 404.
 */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const protocolsParam = params.get("protocols");
  const protocolParam = params.get("protocol");
  if (protocolsParam !== null && protocolParam !== null) {
    return Response.json({ error: "Use either protocol or protocols" }, { status: 400, headers: NO_STORE_HEADERS });
  }
  if (protocolsParam !== null) return batchProtocolPools(protocolsParam);

  const protocol = protocolParam ?? "orca-whirlpool";
  try {
    const payload = await readProtocolPools(protocol);
    if (payload === null) return Response.json({ error: "Not found" }, { status: 404, headers: NO_STORE_HEADERS });
    return Response.json(payload, { headers: CACHE_HEADERS });
  } catch (error) {
    // RHC is served from the cron snapshot when the store is on; its errors carry the store's code.
    if (protocolPoolReadPolicyFor(protocol)?.snapshotBacked && getRwaConfig().enabled) return snapshotError(error);
    return apiError(error, "Protocol pool discovery failed");
  }
}

function parseProtocolList(raw: string): string[] | null {
  const parts = raw.split(",").map((part) => part.trim()).filter((part) => part.length > 0);
  if (parts.length === 0 || parts.length > MAX_BATCH_PROTOCOLS) return null;
  if (parts.some((part) => !PROTOCOL_ID.test(part))) return null;
  return [...new Set(parts)];
}

async function readBatchEntry(protocol: string): Promise<ProtocolPoolBatchEntry> {
  try {
    const payload = await readProtocolPools(protocol);
    if (payload === null) return { ok: false, status: 404, error: "Not found" };
    return { ok: true, ...(payload as Record<string, unknown>) };
  } catch (error) {
    if (protocolPoolReadPolicyFor(protocol)?.snapshotBacked && getRwaConfig().enabled) {
      const response = snapshotError(error);
      const body = await response.json() as { error?: string; code?: string };
      return { ok: false, status: response.status, error: body.error ?? "Protocol pool discovery failed", ...(body.code ? { code: body.code } : {}) };
    }
    const response = apiError(error, "Protocol pool discovery failed");
    const body = await response.json() as { error?: string };
    return { ok: false, status: response.status, error: body.error ?? "Protocol pool discovery failed" };
  }
}

async function batchProtocolPools(raw: string) {
  const protocols = parseProtocolList(raw);
  if (!protocols) {
    return Response.json({ error: "protocols must be a comma-separated list of protocol ids" }, { status: 400, headers: NO_STORE_HEADERS });
  }
  const entries = await Promise.all(protocols.map(async (protocol) => [protocol, await readBatchEntry(protocol)] as const));
  const body = { protocols: Object.fromEntries(entries) };
  const failed = entries.some(([, entry]) => !entry.ok);
  return Response.json(body, { headers: failed ? NO_STORE_HEADERS : CACHE_HEADERS });
}
