/** Real SQL checks are confined to a disposable schema in the dedicated database. */
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { PublicKey, type ParsedTransactionWithMeta } from "@solana/web3.js";
import bs58 from "bs58";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.setConfig({ testTimeout: 30_000 });
import { createRwaDatabase } from "./rwa-postgres-store";
import { MAX_POSITION_HISTORY_RESPONSE_BYTES, PostgresPositionHistoryStore } from "./position-history-postgres-store";
import { MAX_POSITION_HISTORY_TRANSACTIONS, UNVERIFIED_POSITION_HISTORY_UPDATED_AT, type PositionContext, type StoredPositionTransaction } from "./position-history-store-types";
import { syncPositionHistory } from "./position-history-sync";
import { readPortfolioHistory } from "./portfolio/history-snapshot";
import { INCREASE_LIQUIDITY_DISC } from "./position-performance-events";
import type { HistoryConnection } from "./position-performance-history";

const url = process.env.RWA_DB_TEST_URL;
describe.skipIf(!url)("Position PostgreSQL persistence and fencing", () => {
  const schema = `position_it_${randomUUID().replaceAll("-", "")}`;
  const db = url ? createRwaDatabase(url, schema) : null;
  const store = db ? new PostgresPositionHistoryStore(db) : null;
  const context = (mint = "1".repeat(32)): PositionContext => ({ positionMint: mint,
    positionAccount: "2".repeat(32), poolId: "3".repeat(32), mintA: "4".repeat(32),
    mintB: "5".repeat(32), vaultA: "6".repeat(32), vaultB: "7".repeat(32) });
  const opening = (c: PositionContext, char = "a"): StoredPositionTransaction => ({
    signature: char.repeat(64), slot: 10, blockTime: 1000, status: "parsed", receipt: { logs: ["retained"] },
    parserVersion: 1, events: [{ kind: "open", poolState: c.poolId, nftOwner: "8".repeat(32),
      tickLower: 0, tickUpper: 10, liquidity: "12345678901234567890", amountA: "100", amountB: "200" }],
  });
  const claim = async (c = context(), parserVersion = 1) => await store!.request({ op: "claim", context: c, parserVersion });
  const readSnapshot = async (c = context(), parserVersion = 1) =>
    (await store!.request({ op: "read", context: c, parserVersion })).snapshot;
  beforeAll(async () => {
    await db!.unsafe(`CREATE SCHEMA ${schema}`);
    for (const migration of readMigrationFiles({ migrationsFolder: resolve("drizzle") }))
      for (const statement of migration.sql) await db!.unsafe(statement.replaceAll('"public".', `"${schema}".`));
    await db!`INSERT INTO rwa_feed_state(feed_key,pairing_rule_version,summary) VALUES('preserved','v1','{"retained":true}'::jsonb)`;
  }, 30_000);
  afterAll(async () => {
    if (db) { await db!.unsafe(`DROP SCHEMA IF EXISTS ${schema} CASCADE`); await db.end(); }
  }, 30_000);

  it("admits one simultaneous caller, round trips events, suppresses warm receipts and rejects stale revision", async () => {
    const c = context();
    const claims = await Promise.all([claim(c), claim(c)]);
    expect(claims.filter((s) => s.lease)).toHaveLength(1);
    const first = claims.find((s) => s.lease)!;
    const transaction = opening(c);
    const request = { op: "commit" as const, lease: first.lease!,
      state: { headSignature: transaction.signature, backfillBefore: null, complete: true, parserVersion: 1 }, transactions: [transaction] };
    const saved = await store!.request(request);
    expect(saved).toMatchObject({ lease: null, state: { complete: true, revision: 1 } });
    expect(saved.transactions).toEqual([{ ...transaction, receipt: null }]);
    await expect(store!.request(request)).rejects.toMatchObject({ code: "LEASE_LOST" });
    const warm = await claim(c);
    expect(warm.transactions[0]!.receipt).toBeNull();
    await store!.request({ op: "release", lease: warm.lease! });
    const upgraded = await claim(c, 2);
    expect(upgraded.transactions[0]!.receipt).toEqual(transaction.receipt);
    await store!.request({ op: "release", lease: upgraded.lease! });
    const [rwa] = await db!`SELECT summary FROM rwa_feed_state WHERE feed_key='preserved'`;
    expect(rwa!.summary).toEqual({ retained: true });
  });

  it("reads a warm complete ledger within six SQL round trips, including transaction boundaries", async () => {
    const c = context("M".repeat(32)), first = await claim(c), transaction = opening(c, "q");
    await store!.request({ op: "commit", lease: first.lease!, state: { ...first.state,
      complete: true, headSignature: transaction.signature }, transactions: [transaction] });
    const queries: string[] = [];
    const debug = db!.options.debug;
    db!.options.debug = (_connection, query) => { queries.push(query); };
    let warm;
    try { warm = await claim(c); }
    finally { db!.options.debug = debug; }
    expect(warm.lease!.epoch).toBe(first.lease!.epoch + 1);
    expect(warm.transactions).toEqual([{ ...transaction, receipt: null }]);
    expect(queries[0]).toMatch(/^begin/i);
    expect(queries.at(-1)).toMatch(/^commit/i);
    expect(queries.length).toBeLessThanOrEqual(6);
    await store!.request({ op: "release", lease: warm.lease! });
  });

  it("reads a consistent receipt-free snapshot in one statement without acquiring or changing a busy lease", async () => {
    const c = context("R".repeat(32));
    const missing = await store!.request({ op: "read", context: c, parserVersion: 1 });
    expect(missing.snapshot).toBeNull();
    expect(Number.isFinite(Date.parse(missing.readAt))).toBe(true);
    expect(await db!`SELECT position_mint FROM position_history_state WHERE position_mint=${c.positionMint}`).toEqual([]);
    const first = await claim(c), transaction = opening(c, "r");
    await store!.request({ op: "commit", lease: first.lease!, state: { ...first.state,
      complete: true, headSignature: transaction.signature }, transactions: [transaction] });
    const busy = await claim(c);
    const [before] = await db!`SELECT lease_owner,lease_epoch,lease_expires_at,revision,updated_at
      FROM position_history_state WHERE position_mint=${c.positionMint}`;
    const queries: string[] = [], debug = db!.options.debug;
    db!.options.debug = (_connection, query) => { queries.push(query); };
    let read;
    try { read = await readSnapshot(c, 2); }
    finally { db!.options.debug = debug; }
    expect(queries).toHaveLength(1);
    expect(queries[0]).not.toMatch(/FOR UPDATE|\b(?:INSERT|UPDATE|BEGIN|COMMIT)\b/i);
    expect(read).toMatchObject({ lease: null, syncing: true,
      state: { complete: true, parserVersion: 1, revision: 1 },
      transactions: [{ ...transaction, receipt: null }] });
    expect(Number.isFinite(Date.parse(read!.updatedAt))).toBe(true);
    const [after] = await db!`SELECT lease_owner,lease_epoch,lease_expires_at,revision,updated_at
      FROM position_history_state WHERE position_mint=${c.positionMint}`;
    expect(after).toEqual(before);
    await expect(store!.request({ op: "read", context: { ...c, mintA: "S".repeat(32) }, parserVersion: 1 }))
      .rejects.toMatchObject({ code: "CONTEXT_MISMATCH" });
    await store!.request({ op: "release", lease: busy.lease! });
    expect((await readSnapshot(c))!.syncing).toBe(false);
  });

  it("does not certify a new claim or an unchecked commit as fresh", async () => {
    const c = context("V".repeat(32)), first = await claim(c), transaction = opening(c, "v");
    expect((await readSnapshot(c))!.updatedAt).toBe(UNVERIFIED_POSITION_HISTORY_UPDATED_AT);
    await store!.request({ op: "commit", lease: first.lease!, checked: true, state: { ...first.state,
      complete: true, headSignature: transaction.signature }, transactions: [transaction] });
    expect((await readSnapshot(c))!.updatedAt).not.toBe(UNVERIFIED_POSITION_HISTORY_UPDATED_AT);
    const next = await claim(c);
    await store!.request({ op: "commit", lease: next.lease!, state: next.state, transactions: [] });
    expect((await readSnapshot(c))!.updatedAt).toBe(UNVERIFIED_POSITION_HISTORY_UPDATED_AT);
  });

  it("keeps persisted resumed-delta progress unverified until a newer head is synchronized", async () => {
    const key = (byte: number) => new PublicKey(Buffer.alloc(32, byte)).toBase58();
    const c: PositionContext = { positionMint: key(31), positionAccount: key(32), poolId: key(33),
      mintA: key(34), mintB: key(35), vaultA: key(36), vaultB: key(37) };
    const sig = (id: number) => bs58.encode(Buffer.alloc(64, id));
    const first = await claim(c), transaction = { ...opening(c), signature: sig(1), slot: 1 };
    await store!.request({ op: "commit", lease: first.lease!, state: { ...first.state,
      complete: true, headSignature: sig(1), backfillBefore: sig(1), deltaBefore: sig(3), deltaHead: sig(3) },
    transactions: [transaction, { ...transaction, signature: sig(3), slot: 3, events: [] }] });
    const refreshAfter = (await store!.request({ op: "read", context: c, parserVersion: 1 })).readAt;
    const connection: HistoryConnection = {
      getSignaturesForAddress: async (_address, options) =>
        (options?.before === sig(3) ? [2, 1] : [4, 3, 2, 1]).slice(0, options?.limit ?? 500)
          .map((id) => ({ signature: sig(id), slot: id, blockTime: 1000 + id, err: null, memo: null })),
      getParsedTransaction: async (signature) => {
        const id = signature === sig(2) ? 2 : 4;
        const payload = Buffer.alloc(88);
        INCREASE_LIQUIDITY_DISC.copy(payload);
        new PublicKey(c.positionMint).toBuffer().copy(payload, 8);
        return { slot: id, blockTime: 1000 + id,
          transaction: { signatures: [signature], message: { accountKeys: [], instructions: [], recentBlockhash: key(38) } },
          meta: { err: null, fee: 0, preBalances: [], postBalances: [],
            logMessages: [`Program data: ${payload.toString("base64")}`] } } as ParsedTransactionWithMeta;
      },
    };
    const run = () => syncPositionHistory({ context: c, store: store!, connection, maxSignatures: 1 });
    const previousWindow = await run();
    expect(previousWindow.truncated).toBe(true);
    const saved = await readSnapshot(c);
    expect(saved!.state).toMatchObject({ headSignature: sig(3), complete: true, deltaBefore: null, deltaHead: null });
    expect(saved!.updatedAt).toBe(UNVERIFIED_POSITION_HISTORY_UPDATED_AT);
    expect(await readPortfolioHistory({ context: c, store: store!, refreshAfter }))
      .toMatchObject({ historyStatus: "updating", historyRefreshResolved: false, needsSync: true });

    expect((await run()).truncated).toBe(false);
    expect((await readSnapshot(c))!.state.headSignature).toBe(sig(4));
    expect(await readPortfolioHistory({ context: c, store: store!, refreshAfter }))
      .toMatchObject({ historyStatus: "fresh", historyRefreshResolved: true, needsSync: false });
  });

  it("updates successful-check freshness only under the current unexpired lease and revision", async () => {
    const c = context("S".repeat(32)), first = await claim(c);
    const oldTimestamp = "2026-01-01T00:00:00.000Z";
    await db!`UPDATE position_history_state SET updated_at=${oldTimestamp} WHERE position_mint=${c.positionMint}`;
    expect(await store!.request({ op: "release", lease: { ...first.lease!, revision: first.lease!.revision + 1 }, checked: true })).toBe(false);
    expect((await readSnapshot(c))!.updatedAt).toBe(oldTimestamp);
    expect(await store!.request({ op: "release", lease: first.lease! })).toBe(true);
    expect((await readSnapshot(c))!.updatedAt).toBe(oldTimestamp);
    const replacement = await claim(c);
    expect(await store!.request({ op: "release", lease: first.lease!, checked: true })).toBe(false);
    expect(await store!.request({ op: "release", lease: replacement.lease!, checked: true })).toBe(true);
    expect(Date.parse((await readSnapshot(c))!.updatedAt))
      .toBeGreaterThan(Date.parse(oldTimestamp));

    const expired = await claim(c);
    await db!`UPDATE position_history_state SET updated_at=${oldTimestamp},lease_expires_at=clock_timestamp()-interval '1 second'
      WHERE position_mint=${c.positionMint}`;
    expect(await store!.request({ op: "release", lease: expired.lease!, checked: true })).toBe(false);
    const afterExpiry = await readSnapshot(c);
    expect(afterExpiry).toMatchObject({ updatedAt: oldTimestamp, syncing: false });
    // An ordinary cleanup may still clear its own expired lease, without claiming freshness.
    expect(await store!.request({ op: "release", lease: expired.lease! })).toBe(true);
  });

  it("records sync start rather than completion so old in-flight work cannot acknowledge a later refresh", async () => {
    for (const [mint, finish] of [["T", "release"], ["U", "commit"]] as const) {
      const c = context(mint.repeat(32)), first = await claim(c);
      // Represent a worker that began a minute before the new refresh barrier,
      // while retaining a valid lease. No wall-clock sleep is needed.
      await db!`UPDATE position_history_state SET lease_expires_at=clock_timestamp()+interval '60 seconds'
        WHERE position_mint=${c.positionMint}`;
      const barrier = (await store!.request({ op: "read", context: c, parserVersion: 1 }))!.readAt;
      if (finish === "release") {
        expect(await store!.request({ op: "release", lease: first.lease!, checked: true })).toBe(true);
      } else {
        const transaction = opening(c, "t");
        await store!.request({ op: "commit", lease: first.lease!, state: { ...first.state,
          complete: true, headSignature: transaction.signature }, transactions: [transaction], checked: true });
      }
      const completed = await store!.request({ op: "read", context: c, parserVersion: 1 });
      expect(completed.snapshot!.syncing).toBe(false);
      expect(Date.parse(completed.snapshot!.updatedAt)).toBeLessThan(Date.parse(barrier));
      expect(Date.parse(completed!.readAt)).toBeGreaterThanOrEqual(Date.parse(barrier));
    }
  });

  it("keeps an available row unchanged when a caller supplies a different position context", async () => {
    const c = context("N".repeat(32)), first = await claim(c);
    await store!.request({ op: "release", lease: first.lease! });
    const [before] = await db!`SELECT context,parser_version,lease_epoch,lease_owner,lease_expires_at,revision
      FROM position_history_state WHERE position_mint=${c.positionMint}`;
    await expect(claim({ ...c, mintA: "P".repeat(32) }, 2)).rejects.toMatchObject({ code: "CONTEXT_MISMATCH" });
    const [after] = await db!`SELECT context,parser_version,lease_epoch,lease_owner,lease_expires_at,revision
      FROM position_history_state WHERE position_mint=${c.positionMint}`;
    expect(after).toEqual(before);
    const next = await claim(c);
    expect(next.lease!.epoch).toBe(first.lease!.epoch + 1);
    expect(next.state.parserVersion).toBe(1);
    await store!.request({ op: "release", lease: next.lease! });
  });

  it("persists missing delta receipts without advancing a complete checkpoint, then repairs atomically", async () => {
    const c = context();
    const first = await claim(c);
    const pending: StoredPositionTransaction = { ...opening(c, "b"), slot: 11, status: "pending", events: [], receipt: { logs: null } };
    const next = { op: "commit" as const, lease: first.lease!, state: {
      headSignature: pending.signature, backfillBefore: null, complete: true, parserVersion: 1 }, transactions: [pending] };
    await expect(store!.request(next)).rejects.toMatchObject({ code: "INCOMPLETE_HISTORY" });
    expect(await db!`SELECT signature FROM position_history_transactions WHERE signature=${pending.signature}`).toHaveLength(0);
    await store!.request({ ...next, state: { ...next.state, headSignature: first.state.headSignature } });
    const retry = await claim(c);
    expect(retry.state.headSignature).toBe(first.state.headSignature);
    expect(retry.transactions.find((t) => t.signature === pending.signature)!.receipt).toEqual(pending.receipt);
    const parsed = { ...pending, status: "parsed" as const, receipt: null, events: [] };
    await store!.request({ ...next, lease: retry.lease!, transactions: [parsed] });
    const [retained] = await db!`SELECT receipt FROM position_history_transactions WHERE signature=${pending.signature}`;
    expect(retained!.receipt).toEqual(pending.receipt);
  });

  it("persists a parser-upgrade pending opening while retaining the prior complete checkpoint", async () => {
    const c = context("G".repeat(32)), first = await claim(c), transaction = opening(c, "f");
    const completeState = { headSignature: transaction.signature, backfillBefore: null, deltaBefore: null, deltaHead: null, complete: true, parserVersion: 1 };
    await store!.request({ op: "commit", lease: first.lease!, state: completeState, transactions: [transaction] });
    const upgrade = await claim(c, 2);
    const pending = { ...transaction, parserVersion: 2, status: "pending" as const, events: [], receipt: null };
    const saved = await store!.request({ op: "commit", lease: upgrade.lease!,
      state: { ...completeState, parserVersion: 2 }, transactions: [pending] });
    expect(saved.state).toEqual({ ...completeState, parserVersion: 2, revision: 2 });
    expect(saved.transactions).toEqual([{ ...pending, receipt: transaction.receipt }]);
    const retry = await claim(c, 2);
    expect(retry.transactions[0]!.status).toBe("pending");
    const repaired = await store!.request({ op: "commit", lease: retry.lease!,
      state: { ...completeState, parserVersion: 2 }, transactions: [{ ...transaction, parserVersion: 2, receipt: null }] });
    expect(repaired.state).toEqual({ ...completeState, parserVersion: 2, revision: 3 });
    expect(repaired.transactions[0]!.status).toBe("parsed");
    expect(repaired.transactions[0]!.receipt).toBeNull();
    const [raw] = await db!`SELECT receipt FROM position_history_transactions WHERE position_mint=${c.positionMint}`;
    expect(raw!.receipt).toEqual(transaction.receipt);
  });

  it("retains bounded delta progress without advancing a complete head across pending transactions", async () => {
    const c = context("H".repeat(32)), first = await claim(c), transaction = opening(c, "h");
    const completeState = { headSignature: transaction.signature, backfillBefore: null,
      deltaBefore: null, deltaHead: null, complete: true, parserVersion: 1 };
    await store!.request({ op: "commit", lease: first.lease!, state: completeState, transactions: [transaction] });
    const next = await claim(c), pending = { ...transaction, signature: "j".repeat(64), slot: 11,
      status: "pending" as const, events: [], receipt: null };
    const deltaState = { ...completeState, deltaBefore: pending.signature, deltaHead: pending.signature };
    const saved = await store!.request({ op: "commit", lease: next.lease!, state: deltaState, transactions: [pending] });
    expect(saved.state).toEqual({ ...deltaState, revision: 2 });
    const retry = await claim(c);
    await expect(store!.request({ op: "commit", lease: retry.lease!, state: { ...deltaState,
      headSignature: pending.signature }, transactions: [] })).rejects.toMatchObject({ code: "INCOMPLETE_HISTORY" });
    const repaired = await store!.request({ op: "commit", lease: retry.lease!, state: { ...completeState,
      headSignature: pending.signature }, transactions: [{ ...pending, status: "parsed" }] });
    expect(repaired.state).toEqual({ ...completeState, headSignature: pending.signature, revision: 3 });
  });

  it("permanently excludes ignored pre-opening rows from parser replay and pending checks", async () => {
    const c = context("J".repeat(32)), first = await claim(c), transaction = opening(c, "k");
    const ignored = { ...transaction, signature: "m".repeat(64), slot: 5, status: "ignored" as const, events: [] };
    const completeState = { headSignature: transaction.signature, backfillBefore: null,
      deltaBefore: null, deltaHead: null, complete: true, parserVersion: 1 };
    await store!.request({ op: "commit", lease: first.lease!, state: completeState, transactions: [ignored, transaction] });
    const upgrade = await claim(c, 2);
    expect(upgrade.transactions.find((row) => row.status === "ignored")!.receipt).toBeNull();
    expect(upgrade.transactions.find((row) => row.status === "parsed")!.receipt).toEqual(transaction.receipt);
    const saved = await store!.request({ op: "commit", lease: upgrade.lease!, state: { ...completeState, parserVersion: 2 },
      transactions: [ignored, { ...transaction, parserVersion: 2, receipt: null }] });
    expect(saved.state.complete).toBe(true);
    expect(saved.transactions.find((row) => row.status === "ignored")!.parserVersion).toBe(1);
    const [raw] = await db!`SELECT receipt FROM position_history_transactions WHERE position_mint=${c.positionMint} AND status='ignored'`;
    expect(raw!.receipt).toEqual(ignored.receipt);
    await expect(db!`INSERT INTO position_history_transactions(position_mint,signature,slot,status,events,parser_version)
      VALUES(${c.positionMint},${"n".repeat(64)},4,'ignored','[{}]'::jsonb,1)`)
      .rejects.toMatchObject({ constraint_name: "position_history_transactions_events_check" });
  });

  it("rejects incomplete completion, mismatched context and foreign position events", async () => {
    const c = context("9".repeat(32)), first = await claim(c), transaction = opening(c, "c");
    await expect(claim({ ...c, poolId: "A".repeat(32) })).rejects.toMatchObject({ code: "CONTEXT_MISMATCH" });
    await expect(store!.request({ op: "commit", lease: first.lease!, state: { ...first.state,
      complete: true, headSignature: transaction.signature }, transactions: [{ ...transaction, status: "pending", events: [] }] }))
      .rejects.toMatchObject({ code: "INCOMPLETE_HISTORY" });
    await expect(store!.request({ op: "commit", lease: first.lease!, state: first.state,
      transactions: [{ ...transaction, events: [{ kind: "increase", positionNftMint: context().positionMint,
        liquidity: "1", amountA: "1", amountB: "1" }] }] })).rejects.toMatchObject({ code: "INVALID_TRANSACTION" });
    await store!.request({ op: "release", lease: first.lease! });
  });

  it("fences expired epochs and prevents an old release from clearing a replacement lease", async () => {
    const c = context("B".repeat(32)), first = await claim(c);
    await db!`UPDATE position_history_state SET lease_expires_at=clock_timestamp()-interval '1 second' WHERE position_mint=${c.positionMint}`;
    const replacement = await claim(c);
    expect(replacement.lease!.epoch).toBe(first.lease!.epoch + 1);
    expect(await store!.request({ op: "release", lease: first.lease! })).toBe(false);
    await expect(store!.request({ op: "commit", lease: first.lease!, state: first.state, transactions: [] }))
      .rejects.toMatchObject({ code: "LEASE_LOST" });
    expect((await claim(c)).lease).toBeNull();
    await store!.request({ op: "release", lease: replacement.lease! });
  });

  it("commits the maximum 500-row batch within a short SQL transaction", async () => {
    const c = context("D".repeat(32)), first = await claim(c);
    const alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
    const rows = Array.from({ length: 500 }, (_, index) => {
      const signature = (alphabet[Math.floor(index / 58)]! + alphabet[index % 58]!).padStart(64, "1");
      return { ...opening(c), signature, slot: index + 100, events: index ? [] : opening(c).events,
        receipt: { meta: { logMessages: ["batch".repeat(400)] } } };
    });
    const saved = await store!.request({ op: "commit", lease: first.lease!,
      state: { ...first.state, headSignature: rows.at(-1)!.signature, complete: true }, transactions: rows });
    expect(saved.transactions).toHaveLength(500);
    expect(saved.state.revision).toBe(1);
    const [count] = await db!`SELECT count(*)::int AS count FROM position_history_transactions WHERE position_mint=${c.positionMint}`;
    expect(count!.count).toBe(500);
  });

  it("returns at most 500 replay receipts while preserving all transaction metadata and raw data", async () => {
    const c = context("E".repeat(32)), first = await claim(c);
    await store!.request({ op: "release", lease: first.lease! });
    await db!`INSERT INTO position_history_transactions(position_mint,signature,slot,block_time,status,receipt,events,parser_version)
      SELECT ${c.positionMint},lpad(translate(i::text,'0123456789','ABCDEFGHJK'),64,'1'),i,1000,'pending',
        '{"preserved":true}'::jsonb,'[]'::jsonb,1 FROM generate_series(1,501) i`;
    const saved = await claim(c);
    expect(saved.transactions).toHaveLength(501);
    expect(saved.transactions.filter((row) => row.receipt)).toHaveLength(500);
    const [raw] = await db!`SELECT count(*)::int AS count FROM position_history_transactions WHERE position_mint=${c.positionMint} AND receipt IS NOT NULL`;
    expect(raw!.count).toBe(501);
    await store!.request({ op: "release", lease: saved.lease! });
    await db!`UPDATE position_history_transactions SET status='parsed' WHERE position_mint=${c.positionMint}`;
    const upgraded = await claim(c, 2);
    expect(upgraded.transactions.filter((row) => row.receipt)).toHaveLength(500);
    await store!.request({ op: "release", lease: upgraded.lease! });
  });

  it("bounds replay receipt bytes before loading them and progresses past giant receipts on parser upgrades", async () => {
    const c = context("K".repeat(32)), first = await claim(c);
    await store!.request({ op: "release", lease: first.lease! });
    await db!`INSERT INTO position_history_transactions(position_mint,signature,slot,block_time,status,receipt,events,parser_version)
      SELECT ${c.positionMint},lpad(translate(i::text,'0123456789','ABCDEFGHJK'),64,'1'),i,1000,'parsed',
        jsonb_build_object('padding',repeat('x',16384)),'[]'::jsonb,1 FROM generate_series(1,500) i`;
    const giantSignature = "p".repeat(64);
    await db!`INSERT INTO position_history_transactions(position_mint,signature,slot,block_time,status,receipt,events,parser_version)
      VALUES(${c.positionMint},${giantSignature},0,1000,'parsed',
        jsonb_build_object('padding',repeat('x',${MAX_POSITION_HISTORY_RESPONSE_BYTES + 1000})),'[]'::jsonb,1)`;
    const read = await readSnapshot(c, 2);
    expect(read!.transactions).toHaveLength(501);
    expect(read!.transactions.every((transaction) => transaction.receipt === null)).toBe(true);
    expect(Buffer.byteLength(JSON.stringify(read))).toBeLessThan(MAX_POSITION_HISTORY_RESPONSE_BYTES);
    const upgrade = await claim(c, 2);
    expect(upgrade.transactions).toHaveLength(501);
    expect(upgrade.transactions.find((transaction) => transaction.signature === giantSignature)!.receipt).toBeNull();
    const supplied = upgrade.transactions.filter((transaction) => transaction.receipt);
    expect(supplied.length).toBeGreaterThan(0);
    expect(supplied.length).toBeLessThan(500);
    expect(Buffer.byteLength(JSON.stringify(upgrade))).toBeLessThanOrEqual(MAX_POSITION_HISTORY_RESPONSE_BYTES);
    expect(Buffer.byteLength(JSON.stringify(upgrade))).toBeLessThan(4 * 1024 * 1024);
    const saved = await store!.request({ op: "commit", lease: upgrade.lease!,
      state: { ...upgrade.state, parserVersion: 2 }, transactions: supplied.map((transaction) => ({
        ...transaction, parserVersion: 2, receipt: null })) });
    const nextReceipts = saved.transactions.filter((transaction) => transaction.receipt);
    expect(nextReceipts.length).toBeGreaterThan(0);
    const suppliedSignatures = new Set(supplied.map((transaction) => transaction.signature));
    expect(nextReceipts.every((transaction) => !suppliedSignatures.has(transaction.signature))).toBe(true);
    expect(Buffer.byteLength(JSON.stringify(saved))).toBeLessThanOrEqual(MAX_POSITION_HISTORY_RESPONSE_BYTES);
    const [raw] = await db!`SELECT count(*)::int AS count FROM position_history_transactions WHERE position_mint=${c.positionMint} AND receipt IS NOT NULL`;
    expect(raw!.count).toBe(501);
  });

  it("rejects oversized serialized metadata before committing a claimed lease", async () => {
    const c = context("L".repeat(32)), first = await claim(c);
    await store!.request({ op: "release", lease: first.lease! });
    const events = Array.from({ length: 100 }, () => ({ kind: "increase", positionNftMint: c.positionMint,
      liquidity: "1".repeat(78), amountA: "2".repeat(78), amountB: "3".repeat(78) }));
    await db!`INSERT INTO position_history_transactions(position_mint,signature,slot,block_time,status,receipt,events,parser_version)
      SELECT ${c.positionMint},lpad(translate(i::text,'0123456789','ABCDEFGHJK'),64,'1'),i,1000,'parsed',
        NULL,${JSON.stringify(events)}::jsonb,1 FROM generate_series(1,140) i`;
    await expect(claim(c)).rejects.toMatchObject({ code: "POSITION_HISTORY_RESPONSE_TOO_LARGE" });
    await expect(store!.request({ op: "read", context: c, parserVersion: 1 }))
      .rejects.toMatchObject({ code: "POSITION_HISTORY_RESPONSE_TOO_LARGE" });
    const [unchanged] = await db!`SELECT lease_owner,lease_epoch,revision FROM position_history_state WHERE position_mint=${c.positionMint}`;
    expect(unchanged!.lease_owner).toBeNull();
    expect(Number(unchanged!.lease_epoch)).toBe(first.lease!.epoch);
    expect(Number(unchanged!.revision)).toBe(0);
  });

  it("rejects count overflow before writes and rolls back oversized claims without retaining a lease", async () => {
    const c = context("F".repeat(32)), first = await claim(c);
    await db!`INSERT INTO position_history_transactions(position_mint,signature,slot,block_time,status,receipt,events,parser_version)
      SELECT ${c.positionMint},lpad(translate(i::text,'0123456789','ABCDEFGHJK'),64,'1'),i,1000,'parsed',NULL,'[]'::jsonb,1
      FROM generate_series(1,${MAX_POSITION_HISTORY_TRANSACTIONS}) i`;
    const addition = { ...opening(c, "e"), events: [] };
    await expect(store!.request({ op: "commit", lease: first.lease!, state: first.state, transactions: [addition] }))
      .rejects.toMatchObject({ code: "POSITION_HISTORY_TOO_LARGE" });
    const [afterFailure] = await db!`SELECT revision FROM position_history_state WHERE position_mint=${c.positionMint}`;
    expect(Number(afterFailure!.revision)).toBe(0);
    expect(await db!`SELECT signature FROM position_history_transactions WHERE position_mint=${c.positionMint} AND signature=${addition.signature}`).toHaveLength(0);
    // Updating an existing row at the cap must remain possible; only new unique signatures consume capacity.
    const update = { ...addition, signature: "B".padStart(64, "1"), slot: 1, receipt: { changed: true } };
    const capped = await store!.request({ op: "commit", lease: first.lease!, state: first.state, transactions: [update] });
    expect(capped.transactions).toHaveLength(MAX_POSITION_HISTORY_TRANSACTIONS);
    await db!`INSERT INTO position_history_transactions(position_mint,signature,slot,block_time,status,receipt,events,parser_version)
      VALUES(${c.positionMint},${addition.signature},${addition.slot},1000,'parsed',NULL,'[]'::jsonb,1)`;
    await expect(claim(c)).rejects.toMatchObject({ code: "POSITION_HISTORY_TOO_LARGE" });
    await expect(store!.request({ op: "read", context: c, parserVersion: 1 }))
      .rejects.toMatchObject({ code: "POSITION_HISTORY_TOO_LARGE" });
    const [unchanged] = await db!`SELECT lease_owner,lease_epoch,revision FROM position_history_state WHERE position_mint=${c.positionMint}`;
    expect(unchanged!.lease_owner).toBeNull();
    expect(Number(unchanged!.lease_epoch)).toBe(first.lease!.epoch);
    expect(Number(unchanged!.revision)).toBe(1);
  });

  it("stores Meteora, Orca and Byreal checkpoints without rewriting existing Raydium rows", async () => {
    const raydium = context("Y".repeat(32));
    const first = await claim(raydium), transaction = opening(raydium, "y");
    await store!.request({ op: "commit", lease: first.lease!, state: { ...first.state,
      complete: true, headSignature: transaction.signature }, transactions: [transaction] });
    const programs = [
      ["LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo", "P".repeat(32), "m"],
      ["whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc", "Q".repeat(32), "o"],
      ["REALQqNEomY6cQGZJUGwywTBD2UmDT32rZcNnfxQ5N2", "W".repeat(32), "b"],
    ] as const;
    for (const [programId, mint, char] of programs) {
      const c = context(mint);
      const claimed = await store!.request({ op: "claim", context: c, parserVersion: 1, programId });
      const row = opening(c, char);
      await store!.request({ op: "commit", lease: claimed.lease!, state: { ...claimed.state,
        complete: true, headSignature: row.signature }, transactions: [row] });
      const warm = await store!.request({ op: "claim", context: c, parserVersion: 1, programId });
      expect(warm.transactions).toHaveLength(1);
      await store!.request({ op: "release", lease: warm.lease! });
      await expect(store!.request({ op: "claim", context: c, parserVersion: 1 })).rejects.toMatchObject({ code: "CONTEXT_MISMATCH" });
    }
    const [kept] = await db!`SELECT program_id FROM position_history_state WHERE position_mint=${raydium.positionMint}`;
    expect(kept!.program_id).toBe("CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK");
    expect(await db!`SELECT signature FROM position_history_transactions WHERE position_mint=${raydium.positionMint}`).toHaveLength(1);
  });

  it("rolls back all transaction writes when the lease expires during commit", async () => {
    const c = context("C".repeat(32)), first = await claim(c), transaction = opening(c, "d");
    await db!.unsafe(`CREATE FUNCTION ${schema}.slow_position_write() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN PERFORM pg_sleep(0.2); RETURN NEW; END$$`);
    await db!.unsafe(`CREATE TRIGGER slow_position_write BEFORE INSERT ON position_history_transactions FOR EACH ROW EXECUTE FUNCTION ${schema}.slow_position_write()`);
    try {
      await db!`UPDATE position_history_state SET lease_expires_at=clock_timestamp()+interval '100 milliseconds' WHERE position_mint=${c.positionMint}`;
      await expect(store!.request({ op: "commit", lease: first.lease!, state: { ...first.state,
        complete: true, headSignature: transaction.signature }, transactions: [transaction] }))
        .rejects.toMatchObject({ code: "LEASE_LOST" });
      expect(await db!`SELECT signature FROM position_history_transactions WHERE position_mint=${c.positionMint}`).toHaveLength(0);
      const [unchanged] = await db!`SELECT revision,complete FROM position_history_state WHERE position_mint=${c.positionMint}`;
      expect(Number(unchanged!.revision)).toBe(0);
      expect(unchanged!.complete).toBe(false);
    } finally { await db!.unsafe("DROP TRIGGER slow_position_write ON position_history_transactions"); }
  });
});
