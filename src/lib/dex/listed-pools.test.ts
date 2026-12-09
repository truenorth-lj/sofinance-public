import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { setFetchReplay } from "@/lib/test-support/offline-fetch";
import { clearJupiterTagsCache } from "@/lib/rwa-jupiter-tags";
import { clearRwaPairsCache } from "@/lib/rwa-pairs";
import { clearXstocksWhitelistCache } from "@/lib/rwa-xstocks-whitelist";
import { clearListedMeteoraPoolCache } from "./meteora-dlmm/listed-pools.server";
import { clearListedRaydiumPoolCache } from "./raydium-clmm/listed-pools.server";
import { dexRegistry } from "./registry-instance";

/**
 * The real registry, with `knownPool` left in place. Unit tests cannot open the network, so this replays the
 * recorded Raydium discovery responses (the same recording the discovery golden uses) and two recorded Meteora
 * pool documents. Nothing here stubs `isKnownPool`. The store flag is forced off so both env-matrix cells take that
 * discovery path; a dummy database is not the list under test.
 */
const discoveryInputs = JSON.parse(readFileSync(new URL("../pool-metrics/__fixtures__/solana-discovery-inputs.json", import.meta.url), "utf8")) as {
  responses: Record<string, { status: number; body: unknown }>;
};
const meteoraPools = JSON.parse(readFileSync(new URL("./__fixtures__/meteora-listed-pools.json", import.meta.url), "utf8")) as unknown[];
const byKey = new Map(Object.entries(discoveryInputs.responses).map(([url, value]) => {
  const parsed = new URL(url);
  return [`${parsed.hostname.replace(/^lite-/, "")}${parsed.pathname}${parsed.search}`, value];
}));
const jupiterBody = Object.entries(discoveryInputs.responses).find(([url]) => {
  const host = new URL(url).hostname.replace(/^lite-/, "");
  return host.startsWith("api.") && host.endsWith("jup.ag");
})?.[1]?.body;

const LISTED = [
  "DUzBLHZ5RZdftPuWVijsvjupndogRM1adGJpsR7YTJro", // Raydium SPCX/SPCXx 1 bps
  "3ofY6ksvi5m2wRfKmYebCm4EoCWbciWgimaiieeL36hW", // Raydium SPCX/SPCXx 5 bps
  "ERVsqZ1QAdQhoShqPhB2dFGu2CWQAa1tWzpQbi64ku9K", // Raydium INTCx/INTC
  "CxEUkLtuPsmiVgmnaCnEM7Ki6yzLiuP8wE7dVKUTWXdQ", // Raydium MSTRx/MSTR
  "4bMbJzxWyiokwyQC4ndST5sJv6Qnb4viyACzhyFUgRbd", // Raydium TSLAx/TSLA
  "5pw5tNUaZJpUCnYjZ1V3gd7XkLbrb4zA9pir4LFph2mj", // Meteora SPCX-SPCXx
  "8k2c9Kiavx5pbWc2dmzhL7vFp11sLgMcKFfSueq8haAh", // Meteora TSLA-TSLAx
];

function recordedKey(input: RequestInfo | URL): string {
  const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  const parsed = new URL(raw);
  return `${parsed.hostname.replace(/^lite-/, "")}${parsed.pathname}${parsed.search}`;
}

const replay = (async (input: RequestInfo | URL) => {
  const key = recordedKey(input);
  const hit = byKey.get(key);
  if (hit) return new Response(JSON.stringify(hit.body), { status: hit.status, headers: { "content-type": "application/json" } });
  const parsed = new URL(key.startsWith("http") ? key : `https://${key}`);
  if (parsed.hostname.replace(/^lite-/, "").endsWith("jup.ag")) {
    return Response.json(jupiterBody ?? []);
  }
  if (parsed.hostname === "dlmm.datapi.meteora.ag" && parsed.searchParams.get("query") === "xStock") {
    return Response.json({ total: meteoraPools.length, pages: 1, current_page: 1, page_size: 1000, data: meteoraPools });
  }
  if (parsed.hostname === "dlmm.datapi.meteora.ag" && /^\/pools\/[^/]+$/.test(parsed.pathname)) {
    return new Response("", { status: 404 });
  }
  throw new Error(`unrecorded request ${parsed.hostname}${parsed.pathname}${parsed.search}`);
}) as typeof fetch;

describe("isKnownPool on the real registry", () => {
  beforeEach(() => {
    vi.stubEnv("SOFINANCE_RWA_DB_ENABLED", "false");
    clearListedRaydiumPoolCache();
    clearListedMeteoraPoolCache();
    clearRwaPairsCache();
    clearJupiterTagsCache();
    clearXstocksWhitelistCache();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    clearListedRaydiumPoolCache();
    clearListedMeteoraPoolCache();
    clearRwaPairsCache();
    clearJupiterTagsCache();
    clearXstocksWhitelistCache();
  });

  it("accepts the listed SPCX pools and rejects an unknown id", async () => {
    const restore = setFetchReplay(replay);
    try {
      for (const id of LISTED) expect(await dexRegistry.isKnownPool(id), id).toBe(true);
      expect(await dexRegistry.isKnownPool("11111111111111111111111111111111")).toBe(false);
    } finally {
      restore();
    }
  });
});
