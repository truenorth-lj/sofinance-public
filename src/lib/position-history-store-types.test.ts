import { describe, expect, it } from "vitest";
import { getTableConfig } from "drizzle-orm/pg-core";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { resolve } from "node:path";
import { positionHistoryState, positionHistoryTransactions } from "../db/schema";
import { positionStoreRequestSchema } from "./position-history-store-types";

const lease = { positionMint: "1".repeat(32), owner: "b60481d7-4ea4-4e4e-881a-e2d5c90fc44a", epoch: 1, revision: 0 };
const transaction = { signature: "a".repeat(64), slot: 1, blockTime: 10, status: "parsed",
  receipt: { meta: { logMessages: [] } }, parserVersion: 1, events: [{ kind: "increase",
    positionNftMint: lease.positionMint, liquidity: "100000000000000000000", amountA: "10", amountB: "20" }] };
const commit = { op: "commit", lease, state: { headSignature: transaction.signature,
  backfillBefore: null, complete: false, parserVersion: 1 }, transactions: [transaction] };
describe("position history schema and transport validation", () => {
  it("validates read-only snapshot requests and explicit completed-check release flags", () => {
    const context = Object.fromEntries(["positionMint", "positionAccount", "poolId", "mintA", "mintB", "vaultA", "vaultB"]
      .map((key) => [key, "1".repeat(32)]));
    expect(positionStoreRequestSchema.parse({ op: "read", context, parserVersion: 1 }))
      .toEqual({ op: "read", context, parserVersion: 1 });
    const claimed = positionStoreRequestSchema.parse({ op: "claim", context, parserVersion: 1,
      programId: "LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo" });
    expect(claimed.op === "claim" ? claimed.programId : undefined)
      .toBe("LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo");
    expect(positionStoreRequestSchema.safeParse({ op: "claim", context, parserVersion: 1, programId: "11111111111111111111111111111111" }).success).toBe(false);
    expect(positionStoreRequestSchema.safeParse({ op: "read", context, parserVersion: 0 }).success).toBe(false);
    expect(positionStoreRequestSchema.safeParse({ op: "read", context: { ...context, poolId: "invalid" }, parserVersion: 1 }).success).toBe(false);
    expect(positionStoreRequestSchema.parse({ op: "release", lease, checked: true }))
      .toEqual({ op: "release", lease, checked: true });
    expect(positionStoreRequestSchema.safeParse({ op: "release", lease, checked: "true" }).success).toBe(false);
    expect(positionStoreRequestSchema.parse({ ...commit, checked: true })).toEqual({ ...commit, checked: true });
    expect(positionStoreRequestSchema.safeParse({ ...commit, checked: "true" }).success).toBe(false);
  });

  it("adds exactly the two approved tables, keeps replay events and allows the four Solana programs", () => {
    const tables = [positionHistoryState, positionHistoryTransactions].map(getTableConfig);
    expect(tables.map((table) => table.name)).toEqual(["position_history_state", "position_history_transactions"]);
    expect(tables[0]!.checks.map((check) => check.name)).toContain("position_history_state_identity_check");
    expect(tables[1]!.checks.map((check) => check.name)).toContain("position_history_transactions_program_id_check");
    expect(tables[1]!.foreignKeys).toHaveLength(1);
    expect(tables[1]!.primaryKeys[0]!.columns.map((column) => column.name)).toEqual(["position_mint", "signature"]);
    const migrations = readMigrationFiles({ migrationsFolder: resolve("drizzle") });
    const created = migrations.find((entry) => entry.sql.some((statement) => statement.includes('CREATE TABLE "position_history_state"')))!;
    const ddl = created.sql.join("\n");
    expect(ddl.match(/CREATE TABLE/g)).toHaveLength(2);
    expect(ddl).toContain("mainnet-beta");
    expect(ddl).not.toMatch(/DROP |TRUNCATE |ALTER TABLE "rwa_/);
    const expanded = migrations.find((entry) => entry.sql.some((statement) => statement.includes("position_history_state_identity_check")
      && statement.includes("LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo")))!;
    const expandedSql = expanded.sql.join("\n");
    expect(expandedSql).toContain("CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK");
    expect(expandedSql).toContain("whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc");
    expect(expandedSql).toContain("REALQqNEomY6cQGZJUGwywTBD2UmDT32rZcNnfxQ5N2");
    expect(expandedSql).not.toMatch(/DROP TABLE|TRUNCATE |DELETE FROM|ALTER TABLE "rwa_/);
  });
  it("keeps raw integer amounts as exact strings and accepts replayable receipts", () => {
    const parsed = positionStoreRequestSchema.parse(commit);
    expect(parsed).toEqual(commit);
    expect(positionStoreRequestSchema.safeParse({ ...commit, transactions: [{ ...transaction,
      events: [{ ...transaction.events[0], amountA: 10 }] }] }).success).toBe(false);
    expect(positionStoreRequestSchema.safeParse({ ...commit, transactions: [{ ...transaction, slot: Number.MAX_SAFE_INTEGER + 1 }] }).success).toBe(false);
    expect(positionStoreRequestSchema.safeParse({ ...commit, transactions: [{ ...transaction, signature: "invalid" }] }).success).toBe(false);
    expect(positionStoreRequestSchema.safeParse({ ...commit, lease: { ...lease, epoch: 0 } }).success).toBe(false);
  });
  it("validates resumable delta cursors and empty events for ignored transactions", () => {
    expect(positionStoreRequestSchema.safeParse({ ...commit, state: { ...commit.state,
      deltaBefore: transaction.signature, deltaHead: null } }).success).toBe(true);
    expect(positionStoreRequestSchema.safeParse({ ...commit, state: { ...commit.state,
      deltaBefore: "invalid" } }).success).toBe(false);
    expect(positionStoreRequestSchema.safeParse({ ...commit, transactions: [{ ...transaction,
      status: "ignored", events: [] }] }).success).toBe(true);
    expect(positionStoreRequestSchema.safeParse({ ...commit, transactions: [{ ...transaction,
      status: "ignored" }] }).success).toBe(false);
  });
  it("bounds each mutation batch and rejects invalid parser versions", () => {
    expect(positionStoreRequestSchema.safeParse({ ...commit, transactions: Array(500).fill(transaction) }).success).toBe(true);
    expect(positionStoreRequestSchema.safeParse({ ...commit, transactions: Array(501).fill(transaction) }).success).toBe(false);
    expect(positionStoreRequestSchema.safeParse({ ...commit, state: { ...commit.state, parserVersion: 0 } }).success).toBe(false);
  });
});
