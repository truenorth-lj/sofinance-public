import type { Connection } from "@solana/web3.js";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("./open.server", async (importOriginal) => ({ ...await importOriginal<typeof import("./open.server")>(), readByrealPool: vi.fn() }));
vi.mock("@/lib/rwa-pairs", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/rwa-pairs")>(),
  applyOnchainFreezeRisk: async (pairs: unknown[]) => ({ pairs, source: "onchain" as const }),
}));

import liquidityFixture from "../../../../packages/engine/src/protocols/byreal/fixtures/spcx-liquidity-accounts.json";
import { BYREAL_ALLOWLISTED_POOLS } from "@sofinance/engine/protocols/byreal/constants";
import { decodeByrealPool } from "@sofinance/engine/protocols/byreal/layout";
import { readByrealPool, type ByrealPoolSnapshot } from "./open.server";
import { discoverByrealRwaPairs } from "./pairs.server";

const ACCOUNTS = liquidityFixture.accounts as Record<string, { owner: string; data: string } | null>;
const SPEC = BYREAL_ALLOWLISTED_POOLS[0]!;
const POOL = SPEC.poolAddress;
const state = decodeByrealPool(Buffer.from(ACCOUNTS[POOL]!.data, "base64"));
const snapshot = (overrides: Partial<ByrealPoolSnapshot["config"]> = {}, tradeFeeRate = 0): ByrealPoolSnapshot => ({
  poolId: POOL, spec: SPEC, state: { ...state, tradeFeeRate },
  config: { protocolFeeRate: 200_000, tradeFeeRate: 50, fundFeeRate: 0, ...overrides },
  tokenProgram0: "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb", tokenProgram1: "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const geckoPoolBody = (reserve: string | null) => ({
  data: {
    attributes: { volume_usd: { h24: "150000" }, ...(reserve ? { reserve_in_usd: reserve } : {}), base_token_price_usd: "2.17", quote_token_price_usd: "2.17" },
    relationships: { base_token: { data: { id: `solana_${SPEC.mintA}` } }, quote_token: { data: { id: `solana_${SPEC.mintB}` } } },
  },
});
const fetcher = (status = 200): typeof fetch => async (input) => (String(input).endsWith(`/pools/${POOL}`) ? json(geckoPoolBody("34800"), status) : json({}, 404));
const connection = () => ({
  getAccountInfo: async () => null, getMultipleAccountsInfo: async () => [],
  getTokenAccountBalance: async () => ({ value: { uiAmountString: "8000", uiAmount: 8000 } }),
}) as unknown as Connection;

afterEach(() => vi.mocked(readByrealPool).mockReset());

describe("discoverByrealRwaPairs (the cron feed generation)", () => {
  it("publishes the listed pool as a feed-shaped discovery result with coverage metadata", async () => {
    vi.mocked(readByrealPool).mockResolvedValue(snapshot());
    const result = await discoverByrealRwaPairs({ fetcher: fetcher(), connection: connection() });
    expect(result.pairs).toHaveLength(1);
    expect(result.pairs[0]).toMatchObject({ poolAddress: POOL, protocol: "byreal-clmm", tvlUsd: 34_720, volume24hUsd: 150_000 });
    expect(result).toMatchObject({ scannedPools: 1, pagesFetched: 1, scanStats: { allowlisted: 1, listed: 1, gated: 0, blocked: 0 } });
    expect(result.discovery).toMatchObject({ sourcePages: { [POOL]: 1 }, pageCounts: [1], qualificationObservedAt: {} });
    expect(result.discovery!.poolObservedAt[POOL]).toBe(result.fetchedAt);
    expect(result.source).toMatch(/Byreal/);
    expect(JSON.parse(JSON.stringify(result))).toEqual(result);
  });

  it("is all-or-nothing: a pool that cannot be read or priced throws, so the feed keeps its last generation", async () => {
    vi.mocked(readByrealPool).mockRejectedValue(new Error("rpc 429"));
    await expect(discoverByrealRwaPairs({ fetcher: fetcher(), connection: connection() })).rejects.toThrow(/rpc 429/);
    vi.mocked(readByrealPool).mockResolvedValue(snapshot());
    const noPrice: typeof fetch = async () => json({}, 429);
    await expect(discoverByrealRwaPairs({ fetcher: noPrice, connection: { ...connection(), getTokenAccountBalance: async () => { throw new Error("no"); } } as unknown as Connection }))
      .rejects.toThrow(/could not all be read and priced/);
  });
});
