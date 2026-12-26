import { PublicKey, type Connection } from "@solana/web3.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import meteoraAccounts from "../../../packages/engine/src/fixtures/meteora-positions-cbbtc-wbtc.json";
import orcaAccounts from "../../../packages/engine/src/fixtures/orca-positions-cbbtc-wbtc.json";
import { batchAccountReads } from "@/lib/portfolio/account-batch";
import type { PositionHistoryStore } from "@/lib/position-history-store-types";
import { resetPositionHistoryCache } from "@/lib/position-history-cache";
import { createByrealFakeChain, HELD_MINT } from "./byreal-clmm/byreal-clmm.money.fixtures";
import { orcaFakeConnection } from "./orca-whirlpool/orca-whirlpool.fixtures";

vi.mock("server-only", () => ({}));

const chain = vi.hoisted(() => ({ connection: undefined as unknown }));
const store = vi.hoisted(() => ({
  request: vi.fn(async () => {
    throw Object.assign(new Error("POSITION_STORE_UNAVAILABLE"), { code: "POSITION_STORE_UNAVAILABLE" });
  }),
}));

vi.mock("@sofinance/engine/rpc", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@sofinance/engine/rpc")>()),
  rpcConnection: () => chain.connection,
}));
vi.mock("@/lib/config/rwa-env", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/config/rwa-env")>();
  return { ...actual, getRwaConfig: () => ({ ...actual.getRwaConfig(), positionHistoryEnabled: true }) };
});
vi.mock("@/lib/position-history-store", () => ({
  getPositionHistoryStore: () => store as unknown as PositionHistoryStore,
}));
vi.mock("@sofinance/engine/token-prices", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@sofinance/engine/token-prices")>()),
  fetchTokenPricesUsd: vi.fn(async () => new Map()),
}));
vi.mock("@sofinance/engine/token-metadata", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@sofinance/engine/token-metadata")>()),
  getTokenMetadata: vi.fn(async () => ({})),
}));

const { createMeteoraDlmmAdapter } = await import("./meteora-dlmm/adapter.server");
const { createOrcaWhirlpoolAdapter } = await import("./orca-whirlpool/adapter.server");
const { createByrealClmmAdapter } = await import("./byreal-clmm/adapter.server");

const METEORA_POSITION = (meteoraAccounts.positions as string[])[4]!;
const ORCA_POSITION = orcaAccounts.positionMints[orcaAccounts.positions.indexOf(orcaAccounts.positions[2]!)]!;
const CBBTC = "cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij";
const WBTC = "3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh";

function meteoraConnection() {
  const accounts = new Map(Object.entries(meteoraAccounts.accounts as Record<string, { owner: string; data: string } | null>)
    .flatMap(([address, raw]) => raw ? [[address, { owner: new PublicKey(raw.owner), data: Buffer.from(raw.data, "base64") }] as const] : []));
  return {
    getAccountInfo: async (key: PublicKey) => accounts.get(key.toBase58()) ?? null,
    getMultipleAccountsInfo: async (keys: PublicKey[]) => keys.map((key) => accounts.get(key.toBase58()) ?? null),
    getProgramAccounts: async () => [],
    getSignaturesForAddress: async () => [],
    getParsedTransaction: async () => null,
  };
}

beforeEach(() => {
  store.request.mockClear();
  resetPositionHistoryCache();
});

describe("DEX adapter performance uses durable history when Portfolio shares accountReads", () => {
  it("invokes the history store from the Meteora adapter-reads performance path", async () => {
    const connection = meteoraConnection();
    chain.connection = connection;
    const adapter = createMeteoraDlmmAdapter({
      listedPool: async (poolId) => poolId === meteoraAccounts.pool
        ? { poolId, mints: [CBBTC, WBTC], binStep: null, source: "allowlist" }
        : null,
    });
    const result = await adapter.performance(`meteora-dlmm:${METEORA_POSITION}`, {
      accountReads: batchAccountReads(connection as unknown as Connection),
    });
    expect(result.key).toBe(`meteora-dlmm:${METEORA_POSITION}`);
    expect(store.request).toHaveBeenCalled();
  });

  it("invokes the history store from the Orca adapter-reads performance path", async () => {
    const connection = orcaFakeConnection();
    chain.connection = connection;
    const adapter = createOrcaWhirlpoolAdapter();
    const result = await adapter.performance(`orca-whirlpool:${ORCA_POSITION}`, {
      accountReads: batchAccountReads(connection as unknown as Connection),
    });
    expect(result.key).toBe(`orca-whirlpool:${ORCA_POSITION}`);
    expect(store.request).toHaveBeenCalled();
  });

  it("invokes the history store from the Byreal adapter-reads performance path", async () => {
    const fake = createByrealFakeChain({ autoLand: false });
    chain.connection = fake.connection;
    const adapter = createByrealClmmAdapter();
    const result = await adapter.performance(`byreal-clmm:${HELD_MINT}`, {
      accountReads: batchAccountReads(fake.connection as unknown as Connection),
    });
    expect(result.key).toBe(`byreal-clmm:${HELD_MINT}`);
    expect(store.request).toHaveBeenCalled();
  });
});
