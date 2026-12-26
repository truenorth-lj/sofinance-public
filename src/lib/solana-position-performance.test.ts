import { PublicKey } from "@solana/web3.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PairMintHints } from "@sofinance/engine/protocols/types";

vi.mock("server-only", () => ({}));
const historyEnabled = vi.hoisted(() => ({ value: false }));
const historyStore = vi.hoisted(() => ({ current: null as { request: ReturnType<typeof vi.fn> } | null }));
vi.mock("./config/rwa-env", () => ({ getRwaConfig: () => ({ positionHistoryEnabled: historyEnabled.value }) }));
vi.mock("./position-history-store", () => ({
  getPositionHistoryStore: () => {
    if (!historyStore.current) throw new Error("POSITION_STORE_UNAVAILABLE");
    return historyStore.current;
  },
}));
vi.mock("./position-performance-history", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./position-performance-history")>()),
  fetchPositionHistoryTransactions: vi.fn(),
}));
vi.mock("./position-performance-history-load", () => ({ loadPerformanceHistory: vi.fn() }));
vi.mock("@sofinance/engine/token-prices", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@sofinance/engine/token-prices")>()),
  fetchTokenPricesUsd: vi.fn(async () => new Map()),
}));
vi.mock("@sofinance/engine/token-metadata", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@sofinance/engine/token-metadata")>()),
  getTokenMetadata: vi.fn(async () => ({})),
}));

const { fetchPositionHistoryTransactions } = await import("./position-performance-history");
const { loadPerformanceHistory } = await import("./position-performance-history-load");
const { runSolanaPositionPerformance } = await import("./solana-position-performance");
const { METEORA_POSITION_HISTORY_PROGRAM_ID, ORCA_POSITION_HISTORY_PROGRAM_ID, BYREAL_POSITION_HISTORY_PROGRAM_ID } = await import("./position-history-store-types");

const mint = () => PublicKey.unique().toBase58();
const hints: PairMintHints = { a: null, b: null };
const snapshot = {
  positionMint: mint(), positionAccount: mint(), poolId: mint(), mintA: mint(), mintB: mint(),
  decimalsA: 6, decimalsB: 6, tickLower: -10, tickUpper: 10, tickCurrent: 0, rangeSide: "inside" as const,
  liquidity: "100", amounts: { a: 50n, b: 60n }, uncollected: { a: 1n, b: 2n }, mintHints: hints,
  vaultA: mint(), vaultB: mint(), poolPriceBPerA: 1,
};
const context = { positionMint: snapshot.positionMint, positionAccount: snapshot.positionAccount, poolId: snapshot.poolId,
  mintA: snapshot.mintA, mintB: snapshot.mintB, vaultA: snapshot.vaultA, vaultB: snapshot.vaultB };
const openEvent = { kind: "open" as const, poolState: snapshot.poolId, nftOwner: mint(), tickLower: -10, tickUpper: 10,
  liquidity: "100", amountA: "1000", amountB: "2000" };
const historySignature = "a".repeat(64);
const historyItem = { signature: historySignature, slot: 1, blockTime: 1_700_000_000, err: null, logMessages: ["open"],
  parsedTransaction: { slot: 1, blockTime: 1_700_000_000, meta: { err: null, logMessages: ["open"] },
    transaction: { signatures: [historySignature], message: { accountKeys: [], instructions: [], recentBlockhash: mint() } } } };

const venues = [
  { protocol: "meteora-dlmm", programId: METEORA_POSITION_HISTORY_PROGRAM_ID, assumption: "Meteora DLMM" },
  { protocol: "orca-whirlpool", programId: ORCA_POSITION_HISTORY_PROGRAM_ID, assumption: "Orca:" },
  { protocol: "byreal-clmm", programId: BYREAL_POSITION_HISTORY_PROGRAM_ID, assumption: "Byreal:" },
] as const;

beforeEach(() => {
  historyEnabled.value = false;
  historyStore.current = null;
  vi.mocked(fetchPositionHistoryTransactions).mockReset();
  vi.mocked(loadPerformanceHistory).mockReset();
});

describe("shared Solana position performance runner", () => {
  it.each(venues)("builds $protocol metrics from injected parsing and the RPC history reader", async (venue) => {
    vi.mocked(fetchPositionHistoryTransactions).mockResolvedValue({
      items: [historyItem as never], truncated: false, signatureCount: 1,
      metric: { txCount: 1, elapsedMs: 1, provider: "default", source: "getParsedTransactionBatch", defaultTxCount: 1, fallbackReasons: [] },
    });
    const parseReceipt = vi.fn(() => [openEvent]);
    const result = await runSolanaPositionPerformance({
      started: Date.now(), accountsMs: 1, ownsNft: true, connection: { getSignaturesForAddress: vi.fn(), getParsedTransaction: vi.fn() },
      options: { connection: {} as never, historyStore: null, skipPricing: true, nowSeconds: 1_700_000_000 + 86_400, fetcher: vi.fn() as never },
      snapshot, context, programId: venue.programId, protocol: venue.protocol, parseReceipt,
      extraAssumptions: [`${venue.assumption} fees`], incompleteMessage: "incomplete",
      symbols: { initialA: "AAA", initialB: "BBB" },
    });
    expect(parseReceipt).toHaveBeenCalled();
    expect(loadPerformanceHistory).not.toHaveBeenCalled();
    expect(result).toMatchObject({ positionMint: snapshot.positionMint, poolId: snapshot.poolId, openedAt: 1_700_000_000,
      cashflows: { depositedA: "1000", depositedB: "2000", openCount: 1 } });
    expect(result.assumptions).toContain(`${venue.assumption} fees`);
    expect(result.metrics.holdingDays).toBeGreaterThan(0);
  });

  it("uses durable incremental history when a store is injected and keeps skipHistory off the ledger", async () => {
    vi.mocked(loadPerformanceHistory).mockResolvedValue({
      history: [{ signature: historySignature, slot: 1, blockTime: 1_700_000_000, events: [openEvent] }],
      signatureCount: 1, truncated: false,
      metric: { txCount: 1, elapsedMs: 1, provider: "default", source: "databaseIncremental", defaultTxCount: 0, fallbackReasons: [] },
    });
    const store = { request: vi.fn() };
    const durable = await runSolanaPositionPerformance({
      started: Date.now(), accountsMs: 1, ownsNft: null, connection: { getSignaturesForAddress: vi.fn(), getParsedTransaction: vi.fn() },
      options: { skipPricing: true, nowSeconds: 1_700_086_400, historyStore: store, fetcher: vi.fn() as never },
      snapshot, context, programId: ORCA_POSITION_HISTORY_PROGRAM_ID, protocol: "orca-whirlpool",
      parseReceipt: () => [openEvent], extraAssumptions: ["Orca: fees"], incompleteMessage: "incomplete", symbols: {},
    });
    expect(loadPerformanceHistory).toHaveBeenCalledWith(expect.objectContaining({
      store, programId: ORCA_POSITION_HISTORY_PROGRAM_ID, fallbackOnStoreError: true, parseFailure: "throw",
    }));
    expect(fetchPositionHistoryTransactions).not.toHaveBeenCalled();
    expect(durable.historyFetch.source).toBe("databaseIncremental");

    const skipped = await runSolanaPositionPerformance({
      started: Date.now(), accountsMs: 1, ownsNft: null, connection: { getSignaturesForAddress: vi.fn(), getParsedTransaction: vi.fn() },
      options: { skipPricing: true, skipHistory: true, historyStore: store, fetcher: vi.fn() as never },
      snapshot, context, programId: ORCA_POSITION_HISTORY_PROGRAM_ID, protocol: "orca-whirlpool",
      parseReceipt: () => [openEvent], extraAssumptions: ["Orca: fees"], incompleteMessage: "incomplete", symbols: {},
    });
    expect(skipped.history).toEqual([]);
    expect(skipped.truncated).toBe(true);
    expect(loadPerformanceHistory).toHaveBeenCalledTimes(1);
  });

  it("uses the durable store when a connection is present and history is enabled", async () => {
    historyEnabled.value = true;
    const store = { request: vi.fn() };
    historyStore.current = store;
    vi.mocked(loadPerformanceHistory).mockResolvedValue({
      history: [{ signature: historySignature, slot: 1, blockTime: 1_700_000_000, events: [openEvent] }],
      signatureCount: 1, truncated: false,
      metric: { txCount: 1, elapsedMs: 1, provider: "default", source: "databaseIncremental", defaultTxCount: 0, fallbackReasons: [] },
    });
    await runSolanaPositionPerformance({
      started: Date.now(), accountsMs: 1, ownsNft: true, connection: { getSignaturesForAddress: vi.fn(), getParsedTransaction: vi.fn() },
      options: { connection: {} as never, skipPricing: true, nowSeconds: 1_700_086_400, fetcher: vi.fn() as never },
      snapshot, context, programId: METEORA_POSITION_HISTORY_PROGRAM_ID, protocol: "meteora-dlmm",
      parseReceipt: () => [openEvent], extraAssumptions: ["Meteora DLMM fees"], incompleteMessage: "incomplete", symbols: {},
    });
    expect(loadPerformanceHistory).toHaveBeenCalledWith(expect.objectContaining({ store, fallbackOnStoreError: true }));
    expect(fetchPositionHistoryTransactions).not.toHaveBeenCalled();
  });
});
