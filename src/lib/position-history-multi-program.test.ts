import { PublicKey, type ParsedTransactionWithMeta, type ConfirmedSignatureInfo,
  type SignaturesForAddressOptions, type Finality } from "@solana/web3.js";
import bs58 from "bs58";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { syncPositionHistory } from "./position-history-sync";
import { loadPerformanceHistory, isPositionHistoryStoreFallback } from "./position-performance-history-load";
import {
  BYREAL_POSITION_HISTORY_PROGRAM_ID, METEORA_POSITION_HISTORY_PROGRAM_ID, ORCA_POSITION_HISTORY_PROGRAM_ID,
  POSITION_HISTORY_PARSER_VERSION, PositionHistoryStoreError, RAYDIUM_POSITION_HISTORY_PROGRAM_ID,
  positionStoreRequestSchema, type PositionHistoryProgramId, type PositionHistorySnapshot, type PositionHistoryStore,
  type PositionStoreHandlers, type PositionStoreOperation, type PositionStoreRequest, type PositionStoreResultMap,
} from "./position-history-store-types";
import type { PositionEventContext } from "./position-performance-events";
import type { HistoryConnection } from "./position-performance-history";
import { resetPositionHistoryCache } from "./position-history-cache";

vi.mock("server-only", () => ({}));

const key = () => PublicKey.unique().toBase58();
const signature = (id: number) => {
  const bytes = Buffer.alloc(64, 1);
  bytes.writeUInt32BE(id, 60);
  return bs58.encode(bytes);
};

function context(): PositionEventContext {
  return { positionMint: key(), positionAccount: key(), poolId: key(), mintA: key(), mintB: key(), vaultA: key(), vaultB: key() };
}

function receipt(id: number, open: boolean): ParsedTransactionWithMeta {
  return { slot: id, blockTime: 1_700_000_000 + id,
    transaction: { signatures: [signature(id)], message: { accountKeys: [], instructions: [], recentBlockhash: key() } },
    meta: { err: null, fee: 0, preBalances: [], postBalances: [], logMessages: [open ? "open" : "increase"] },
  } as ParsedTransactionWithMeta;
}

class MemoryStore implements PositionHistoryStore {
  snapshot: PositionHistorySnapshot = { lease: null, state: { headSignature: null, backfillBefore: null,
    complete: false, revision: 0, parserVersion: POSITION_HISTORY_PARSER_VERSION }, transactions: [] };
  programId: PositionHistoryProgramId | null = null;
  claims: PositionHistoryProgramId[] = [];
  rejectProgram?: PositionHistoryProgramId;
  unavailable = false;
  constructor(private readonly mint: string) {}
  async request<K extends PositionStoreOperation>(input: PositionStoreRequest<K>): Promise<PositionStoreResultMap[K]> {
    positionStoreRequestSchema.parse(input);
    if (this.unavailable) throw new PositionHistoryStoreError("POSITION_STORE_UNAVAILABLE");
    return this.handlers[input.op](input);
  }
  private readonly handlers: PositionStoreHandlers = {
    read: async () => ({ readAt: "2026-12-26T00:00:00.000Z", snapshot: { ...structuredClone(this.snapshot), lease: null,
      updatedAt: "2026-12-26T00:00:00.000Z", syncing: false } }),
    claim: async (input) => {
      const programId = input.programId ?? RAYDIUM_POSITION_HISTORY_PROGRAM_ID;
      this.claims.push(programId);
      if (this.rejectProgram === programId) {
        const error = new PositionHistoryStoreError("POSITION_STORE_UNAVAILABLE");
        Object.assign(error, { pgCode: "23514" });
        throw error;
      }
      if (this.programId && this.programId !== programId) throw new PositionHistoryStoreError("CONTEXT_MISMATCH");
      this.programId = programId;
      return { ...structuredClone(this.snapshot), lease: { positionMint: this.mint,
        owner: "2de80986-8a40-4a34-9d4e-c5f8b30a676e", epoch: this.claims.length, revision: this.snapshot.state.revision } };
    },
    release: async () => true,
    commit: async (input) => {
      const rows = new Map(this.snapshot.transactions.map(row => [row.signature, row]));
      for (const row of input.transactions) rows.set(row.signature, structuredClone(row));
      this.snapshot = { lease: null, state: { ...input.state, revision: this.snapshot.state.revision + 1 },
        transactions: [...rows.values()] };
      return structuredClone(this.snapshot);
    },
  };
}

function rpc(ids: number[], expected: { commitment?: Finality } = {}) {
  const txs = new Map(ids.map(id => [id, receipt(id, id === Math.min(...ids))]));
  const signatures = vi.fn(async (_address: PublicKey, options: SignaturesForAddressOptions | undefined,
    commitment: Finality | undefined): Promise<ConfirmedSignatureInfo[]> => {
    expect(commitment).toBe(expected.commitment ?? "finalized");
    const start = options?.before ? ids.findIndex(id => signature(id) === options.before) + 1 : 0;
    return ids.slice(start, start + (options?.limit ?? 500)).map(id => ({
      signature: signature(id), slot: id, blockTime: 1_700_000_000 + id, err: null, memo: null }));
  });
  const parsed = vi.fn(async (sig: string) => txs.get(ids.find(id => signature(id) === sig)!) ?? null);
  return { connection: { getSignaturesForAddress: signatures, getParsedTransaction: parsed } as HistoryConnection, parsed };
}

const programs = [
  ["meteora-dlmm", METEORA_POSITION_HISTORY_PROGRAM_ID],
  ["orca-whirlpool", ORCA_POSITION_HISTORY_PROGRAM_ID],
  ["byreal-clmm", BYREAL_POSITION_HISTORY_PROGRAM_ID],
] as const;

beforeEach(() => { resetPositionHistoryCache(); });

describe("multi-program durable position history", () => {
  it.each(programs)("cold-starts and incrementally updates %s without duplicate rows", async (_name, programId) => {
    const ctx = context();
    const store = new MemoryStore(ctx.positionMint);
    const parseReceipt = (tx: ParsedTransactionWithMeta) => tx.meta?.logMessages?.[0] === "open"
      ? [{ kind: "open" as const, poolState: ctx.poolId, nftOwner: key(), tickLower: 0, tickUpper: 10,
        liquidity: "1", amountA: "10", amountB: "20" }]
      : [{ kind: "increase" as const, positionNftMint: ctx.positionMint, liquidity: "1", amountA: "3", amountB: "4" }];
    const first = rpc([2, 1]);
    const cold = await syncPositionHistory({ context: ctx, store, connection: first.connection, maxSignatures: 100,
      programId, parseReceipt, parseFailure: "throw" });
    expect(store.claims).toEqual([programId]);
    expect(cold.history.map(row => row.signature)).toEqual([signature(1), signature(2)]);
    expect(store.snapshot.transactions).toHaveLength(2);
    expect(store.snapshot.state.complete).toBe(true);

    const warm = await syncPositionHistory({ context: ctx, store, connection: first.connection, maxSignatures: 100,
      programId, parseReceipt, parseFailure: "throw" });
    expect(warm.metric.fetchedTxCount).toBe(0);
    expect(store.snapshot.transactions).toHaveLength(2);
    expect(new Set(store.snapshot.transactions.map(row => row.signature)).size).toBe(2);

    const next = rpc([3, 2, 1]);
    const incremental = await syncPositionHistory({ context: ctx, store, connection: next.connection, maxSignatures: 100,
      programId, parseReceipt, parseFailure: "throw" });
    expect(incremental.history.map(row => row.signature)).toEqual([signature(1), signature(2), signature(3)]);
    expect(store.snapshot.transactions).toHaveLength(3);
    expect(store.snapshot.state.headSignature).toBe(signature(3));
    expect(next.parsed.mock.calls.map(call => call[0])).toEqual([signature(3)]);
  });

  it("falls back to the RPC reader when the store is unavailable", async () => {
    const ctx = context();
    const store = new MemoryStore(ctx.positionMint);
    store.unavailable = true;
    const upstream = rpc([1], { commitment: "confirmed" });
    const parseReceipt = () => [{ kind: "open" as const, poolState: ctx.poolId, nftOwner: key(), tickLower: 0, tickUpper: 1,
      liquidity: "1", amountA: "1", amountB: "1" }];
    const result = await loadPerformanceHistory({
      address: new PublicKey(ctx.positionAccount), maxSignatures: 100, connection: upstream.connection,
      provider: "default", context: ctx, store, programId: METEORA_POSITION_HISTORY_PROGRAM_ID,
      parseReceipt, parseFailure: "throw", fallbackOnStoreError: true,
    });
    expect(result.history).toHaveLength(1);
    expect(result.metric.source).toBe("getParsedTransactionBatch");
    expect(upstream.parsed).toHaveBeenCalled();
  });

  it("falls back when an unmigrated check constraint rejects a new program_id", async () => {
    const ctx = context();
    const store = new MemoryStore(ctx.positionMint);
    store.rejectProgram = ORCA_POSITION_HISTORY_PROGRAM_ID;
    const upstream = rpc([1], { commitment: "confirmed" });
    const result = await loadPerformanceHistory({
      address: new PublicKey(ctx.positionAccount), maxSignatures: 100, connection: upstream.connection,
      provider: "default", context: ctx, store, programId: ORCA_POSITION_HISTORY_PROGRAM_ID,
      parseReceipt: () => [{ kind: "increase", positionNftMint: ctx.positionMint, liquidity: "1", amountA: "1", amountB: "1" }],
      parseFailure: "throw", fallbackOnStoreError: true,
    });
    expect(result.metric.source).toBe("getParsedTransactionBatch");
    expect(result.history).toHaveLength(1);
    expect(isPositionHistoryStoreFallback(Object.assign(new PositionHistoryStoreError("POSITION_STORE_UNAVAILABLE"), { pgCode: "23514" }))).toBe(true);
    expect(isPositionHistoryStoreFallback(Object.assign(new Error("check"), { code: "23514" }))).toBe(true);
    expect(isPositionHistoryStoreFallback(new PositionHistoryStoreError("INVALID_TRANSACTION"))).toBe(false);
  });

  it("does not fall back when the store rejects a transaction shape", async () => {
    const ctx = context();
    const store: PositionHistoryStore = {
      request: async () => { throw new PositionHistoryStoreError("INVALID_TRANSACTION"); },
    };
    await expect(loadPerformanceHistory({
      address: new PublicKey(ctx.positionAccount), maxSignatures: 100, connection: rpc([1]).connection,
      provider: "default", context: ctx, store, programId: METEORA_POSITION_HISTORY_PROGRAM_ID,
      parseReceipt: () => [], parseFailure: "throw", fallbackOnStoreError: true,
    })).rejects.toMatchObject({ code: "INVALID_TRANSACTION" });
  });

  it("does not fall back Raydium store failures unless asked", async () => {
    const ctx = context();
    const store = new MemoryStore(ctx.positionMint);
    store.unavailable = true;
    await expect(loadPerformanceHistory({
      address: new PublicKey(ctx.positionAccount), maxSignatures: 100, connection: rpc([1]).connection,
      provider: "default", context: ctx, store,
    })).rejects.toMatchObject({ code: "POSITION_STORE_UNAVAILABLE" });
  });
});
